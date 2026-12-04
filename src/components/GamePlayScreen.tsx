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
  TowerLevelStatus,
  TowerQuestion,
  UsedAnswerRecord,
} from '../game/types';
import { PixelIcon } from '../pixel/PixelIcons';
import { PixelSceneBackdrop } from '../pixel/PixelSceneBackdrop';
import { TopicPixelIcon } from '../pixel/TopicPixelIcons';
import {
  fetchInfiniteNextQuestions,
  validatePlayerAnswer,
} from '../services/api';
import { LocalCountdownDisplay } from './CountdownDisplay';
import { TopicIntroCover } from './TopicIntroCover';
import { TowerVisual, type TowerTierInfo } from './TowerVisual';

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
}) => {
  const isInfinite = gameMode === 'infinite';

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
  const [celebrateSummit, setCelebrateSummit] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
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
  const { ensureFormVisible } = useMobileKeyboardViewport(formRef);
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
    };
  }, []);

  // Initialize run (Classic: instant local Floors 1-7; Infinite: instant local Floors 1-6)
  useEffect(() => {
    runSessionRef.current += 1;
    finishedRef.current = false;
    prefetchInFlightRef.current = false;
    refocusAfterValidationRef.current = 'none';

    if (transitionTimeoutRef.current !== null) {
      window.clearTimeout(transitionTimeoutRef.current);
      transitionTimeoutRef.current = null;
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
    setCelebrateSummit(false);
    setIsPaused(false);
    setShowIntroCover(true);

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
  }, [topic.id, runKey, isInfinite]);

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
    setAscendingLevel(currentQuestion.level);
    setFeedback({
      type: 'accepted',
      message: `Aceptada: ${verdict.canonicalAnswer}`,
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
      transitionTimeoutRef.current = window.setTimeout(() => {
        soundEngine.play('levelUp');
        setCurrentIndex((prev) => prev + 1);
        resetFloorTimer();
        setInputValue('');
        setAttemptsOnLevel(0);
        setFeedback({ type: 'idle' });
        setAscendingLevel(null);
        setIsTransitioning(false);
      }, 1220);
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

  const towerTiers: TowerTierInfo[] = useMemo(() => {
    const outcomeMap = new Map(outcomes.map((o) => [o.level, o]));

    if (isInfinite) {
      const windowStart = Math.max(1, activeFloorNumber - 4);
      return Array.from({ length: TOTAL_TOWER_LEVELS }, (_, idx) => {
        const level = windowStart + idx;
        const done = outcomeMap.get(level);
        let status: TowerLevelStatus = 'locked';
        if (done?.status === 'completed') {
          status = 'completed';
        } else if (done?.status === 'failed') {
          status = 'failed';
        } else if (level === activeFloorNumber) {
          status = 'active';
        }
        return {
          level,
          status,
          answer: done?.acceptedAnswer,
        };
      });
    }

    return Array.from({ length: TOTAL_TOWER_LEVELS }, (_, idx) => {
      const level = idx + 1;
      const done = outcomeMap.get(level);
      let status: TowerLevelStatus = 'locked';
      if (done?.status === 'completed') {
        status = 'completed';
      } else if (done?.status === 'failed') {
        status = 'failed';
      } else if (level === currentIndex + 1 && !celebrateSummit) {
        status = 'active';
      }
      return {
        level,
        status,
        answer: done?.acceptedAnswer,
      };
    });
  }, [outcomes, currentIndex, celebrateSummit, isInfinite, activeFloorNumber]);

  const displayedUsedAnswers = useMemo(
    () => (isInfinite ? [...usedAnswers].reverse() : usedAnswers),
    [isInfinite, usedAnswers]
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
      <TopicIntroCover
        topic={topic}
        modeLabel={isInfinite ? 'Modo Infinito' : 'Torre Clásica'}
        source="manual"
        activeAvatarId={activeAvatarId}
        onComplete={() => setShowIntroCover(false)}
      />
    );
  }

  return (
    <div className="app-screen-shell relative w-full bg-[#101426] text-[#F2E8D5] flex flex-col">
      {/* 16-Bit Atmospheric Night Pagoda Backdrop */}
      <PixelSceneBackdrop variant="arena" dimLevel="deep" />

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

      {/* Main Arena */}
      <main className="keyboard-safe-main landscape-compact-main relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col justify-start lg:justify-center px-3.5 py-3 sm:px-8 sm:py-6">
        {!loading && currentQuestion && (
          <p role="status" aria-live="polite" className="sr-only">
            {isInfinite
              ? `Piso ${activeFloorNumber}, dificultad ${currentQuestion.difficulty}.`
              : `Nivel ${currentQuestion.level} de ${TOTAL_TOWER_LEVELS}, dificultad ${currentQuestion.difficulty}.`}
          </p>
        )}
        {loading ? (
          <div className="rpg-panel mx-auto flex max-w-md flex-col items-center justify-center px-8 py-12 text-center">
            <PixelIcon name="hourglass" size={40} className="animate-px-float" />
            <h2 className="mt-5 font-pixel-title text-sm sm:text-base leading-relaxed text-[#F0C66A] px-text-shadow">
              CONSTRUYENDO TORRE DE {topic.name.toUpperCase()}
            </h2>
            <p className="mt-3 font-pixel-body text-sm sm:text-base text-[#D8CCB6]">
              Preparando siete pisos progresivos sin contradicciones...
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-3 sm:gap-5 lg:grid lg:grid-cols-[minmax(0,1.42fr)_230px_minmax(240px,0.75fr)] lg:items-center lg:gap-7">
            {/* Mobile Compact Horizontal Pagoda (mounted only below lg breakpoint) */}
            {!isDesktopLg && (
              <div className="lg:hidden">
                <TowerVisual
                  tiers={towerTiers}
                  variant="horizontal"
                  gameMode={gameMode}
                  topicId={topic.id}
                  activeAvatarId={activeAvatarId}
                  isUrgent={isUrgent}
                  totalCompletedCount={completedTotal}
                  bestInfiniteFloor={infiniteBestFloor}
                  ascendingLevel={ascendingLevel}
                  celebrateSummit={celebrateSummit}
                />
              </div>
            )}

            {/* LEFT / PRIMARY PROTAGONIST RPG DIALOGUE STAGE: Timer + Question + Input */}
            <section
              aria-label="Pregunta actual y respuesta"
              className={`flex flex-col p-3.5 sm:p-6 lg:p-7 ${
                isExtremeFloor ? 'rpg-panel-gold' : 'rpg-panel-cyan'
              }`}
            >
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

              {waitingForNextFloor ? (
                <div
                  data-testid="forging-next-floor"
                  className="my-12 flex flex-col items-center justify-center text-center"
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
                  <div className="rpg-inset landscape-compact-question mt-3 mb-3.5 sm:mt-5 sm:mb-5 lg:mt-6 lg:mb-6 min-h-[76px] sm:min-h-[112px] lg:min-h-[128px] flex items-center px-3.5 py-3 sm:px-5 sm:py-5">
                    <h1
                      data-testid="question-prompt"
                      className="font-pixel-body text-[18px] sm:text-[24px] lg:text-[26px] font-bold leading-[1.35] sm:leading-[1.42] text-[#FFFDF7]"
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
                    <div className="flex flex-col gap-2.5 sm:gap-3 sm:flex-row">
                      <input
                        ref={inputRef}
                        id="answer-input"
                        type="text"
                        enterKeyHint="send"
                        autoComplete="off"
                        autoCorrect="off"
                        spellCheck={false}
                        disabled={isValidating || isTransitioning || isPaused}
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
                        className={`rpg-input min-h-[50px] sm:min-h-[54px] flex-1 px-3.5 sm:px-4 py-2.5 sm:py-3 text-base sm:text-xl font-semibold disabled:opacity-60 ${inputStateClass}`}
                      />

                      <button
                        type="submit"
                        disabled={isValidating || isTransitioning || isPaused}
                        className="rpg-btn rpg-btn-gold min-h-[48px] sm:min-h-[52px] px-5 py-2.5 sm:py-3 font-pixel-title text-xs sm:text-sm tracking-wider shrink-0"
                      >
                        {isValidating ? (
                          <>
                            <PixelIcon
                              name="hourglass"
                              size={18}
                              tone="dark"
                              className="animate-px-float"
                            />
                            VALIDANDO
                          </>
                        ) : (
                          <>
                            CONFIRMAR
                            <PixelIcon name="send" size={16} tone="dark" />
                          </>
                        )}
                      </button>
                    </div>
                  </form>

                  {/* Inline Retro RPG Status Feedback Banner */}
                  <div
                    id="gameplay-feedback-banner"
                    aria-live="polite"
                    className="mt-3 sm:mt-4 min-h-[44px] sm:min-h-[48px] flex items-center"
                  >
                    {feedback.type === 'accepted' && (
                      <div className="rpg-panel-green flex w-full items-center justify-between gap-3 px-4 py-2.5 text-sm sm:text-base text-[#7FB5A4]">
                        <span className="flex items-center gap-2.5 font-bold text-[#F2E8D5]">
                          <PixelIcon name="check" size={18} />
                          {feedback.message}
                        </span>
                        <span className="flex items-center gap-1 font-pixel-hud text-2xl leading-none text-[#F0C66A] whitespace-nowrap">
                          <PixelIcon name="arrowUp" size={16} />+
                          {feedback.points} PTS
                        </span>
                      </div>
                    )}

                    {feedback.type === 'invalid' && (
                      <div className="rpg-panel-coral flex w-full items-center gap-2.5 px-4 py-2.5 font-pixel-body text-sm sm:text-base font-medium text-[#F2ACA6]">
                        <PixelIcon name="cross" size={18} />
                        <span>{feedback.message}</span>
                      </div>
                    )}

                    {feedback.type === 'duplicate' && (
                      <div className="rpg-panel-gold flex w-full items-center gap-2.5 px-4 py-2.5 font-pixel-body text-sm sm:text-base font-medium text-[#FCE6A6]">
                        <PixelIcon name="alert" size={18} />
                        <span>{feedback.message}</span>
                      </div>
                    )}

                    {feedback.type === 'error' && (
                      <div className="rpg-panel-cyan flex w-full items-center gap-2.5 px-4 py-2.5 font-pixel-body text-sm sm:text-base font-medium text-[#77D8D5]">
                        <PixelIcon name="alert" size={18} />
                        <span>{feedback.message}</span>
                      </div>
                    )}

                    {feedback.type === 'timeout' && (
                      <div className="rpg-panel-coral flex w-full items-center gap-2.5 px-4 py-2.5 font-pixel-body text-sm sm:text-base font-bold text-[#F2ACA6]">
                        <PixelIcon name="clock" size={18} />
                        <span>{feedback.message}</span>
                      </div>
                    )}

                    {feedback.type === 'idle' && (
                      <p className="font-pixel-body text-sm leading-relaxed text-[#C4D0E5]">
                        {isInfinite
                          ? isExtremeFloor
                            ? 'Zona de Trampa Extrema (piso 11+): preguntas cerradas con un máximo de 1–2 respuestas restantes.'
                            : activeFloorNumber >= 7
                              ? 'Zona de Acorralamiento (pisos 7–10): preguntas específicas con solo 1–3 respuestas válidas sin usar.'
                              : 'Pisos 1–7 del banco curado · Desde el piso 8 la IA forja trampas con tus respuestas selladas.'
                          : activeFloorNumber === 7
                            ? 'Cima cerrada: pregunta predictiva basada en tus 6 respuestas previas (1–3 salidas posibles).'
                            : 'Recuerda: ninguna respuesta sellada podrá repetirse en niveles superiores.'}
                      </p>
                    )}
                  </div>
                </>
              ) : null}
            </section>

            {/* CENTER SPINE (Desktop): Reactive 7-Level Pixel Pagoda Tower (mounted only at lg+) */}
            {isDesktopLg && (
              <div className="hidden lg:flex lg:justify-center">
                <TowerVisual
                  tiers={towerTiers}
                  variant="vertical"
                  gameMode={gameMode}
                  topicId={topic.id}
                  activeAvatarId={activeAvatarId}
                  isUrgent={isUrgent}
                  totalCompletedCount={completedTotal}
                  bestInfiniteFloor={infiniteBestFloor}
                  ascendingLevel={ascendingLevel}
                  celebrateSummit={celebrateSummit}
                />
              </div>
            )}

            {/* RIGHT LEDGER: Sealed / Used Answers Scroll */}
            <section
              aria-label="Respuestas utilizadas en esta partida"
              className="rpg-panel-dark p-4 sm:p-5"
            >
              <div className="flex items-center justify-between border-b-2 border-[#394D70] pb-2.5">
                <h2 className="font-pixel-title text-xs tracking-wider text-[#F0C66A] px-text-shadow">
                  SELLADAS
                </h2>
                <span className="font-pixel-hud text-xl leading-none text-[#77D8D5]">
                  {isInfinite
                    ? `${usedAnswers.length} BLOQ.`
                    : `${usedAnswers.length}/7`}
                </span>
              </div>

              {usedAnswers.length === 0 ? (
                <p className="mt-4 font-pixel-body text-sm leading-relaxed text-[#C4D0E5]">
                  Aún no has sellado ninguna respuesta. Las que aciertes aparecerán aquí y quedarán bloqueadas hasta el final.
                </p>
              ) : (
                <ul
                  data-testid="used-answers-list"
                  className="mt-3.5 max-h-[360px] space-y-2 overflow-y-auto pr-1"
                >
                  {displayedUsedAnswers.map((item) => (
                    <li
                      key={`${item.level}-${item.canonicalId}`}
                      className="rpg-inset flex items-center justify-between gap-2 px-3 py-2 text-sm"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-pixel-hud text-lg leading-none text-[#C9ADF0] shrink-0">
                          {isInfinite ? `P${item.level}` : `N${item.level}`}
                        </span>
                        <span className="truncate font-pixel-body text-sm font-semibold text-[#F2E8D5]">
                          {item.canonicalName}
                        </span>
                      </div>
                      <PixelIcon name="lock" size={14} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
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
    </div>
  );
};
