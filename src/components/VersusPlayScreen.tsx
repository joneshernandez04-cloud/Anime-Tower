import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { findUsedCollision } from '../game/matcher';
import {
  buildInfiniteSeedQuestions,
  mergeUniqueUpcomingQuestions,
  selectPredictiveFloor7Question,
} from '../game/questionBank';
import {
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
  isCoarsePointerDevice,
  useMobileKeyboardViewport,
} from '../hooks/useMobileKeyboardViewport';
import { useShakeAnimation } from '../hooks/useShakeAnimation';
import type {
  GameSettings,
  TopicDefinition,
  TowerLevelStatus,
  TowerQuestion,
  VersusFloorOutcome,
  VersusMatchSummary,
  VersusTeam,
  VersusTopicSource,
  VersusUsedAnswerRecord,
} from '../game/types';
import { PixelIcon } from '../pixel/PixelIcons';
import { PixelSceneBackdrop } from '../pixel/PixelSceneBackdrop';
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

interface VersusPlayScreenProps {
  topic: TopicDefinition;
  topicSource: VersusTopicSource;
  redName: string;
  blueName: string;
  redAvatarId?: string;
  blueAvatarId?: string;
  startingTeam: VersusTeam;
  settings: GameSettings;
  runKey: number;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onFinish: (summary: VersusMatchSummary) => void;
  onRestartDuel: () => void;
  onExitToSetup: () => void;
  onPauseStateChange: (paused: boolean) => void;
}

type TurnPhase = 'intro' | 'handoff' | 'active';

type FeedbackState =
  | { type: 'idle' }
  | { type: 'accepted'; message: string; points: number }
  | { type: 'invalid'; message: string }
  | { type: 'duplicate'; message: string }
  | { type: 'error'; message: string }
  | { type: 'timeout'; message: string };

const PLAY_ICON_DARK_OVERRIDES: Record<string, string> = {
  y: '#101426',
  g: '#101426',
  O: '#080B16',
  d: '#101426',
};

export const VersusPlayScreen: React.FC<VersusPlayScreenProps> = ({
  topic,
  topicSource,
  redName,
  blueName,
  redAvatarId = 'classic_climber',
  blueAvatarId = 'classic_climber',
  startingTeam,
  settings,
  runKey,
  soundEnabled,
  onToggleSound,
  onFinish,
  onRestartDuel,
  onExitToSetup,
  onPauseStateChange,
}) => {
  const [questions, setQuestions] = useState<TowerQuestion[]>([]);
  const [isPrefetching, setIsPrefetching] = useState(false);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [activeTeam, setActiveTeam] = useState<VersusTeam>(startingTeam);
  const [phase, setPhase] = useState<TurnPhase>('intro');
  const [handoffReadyUnlocked, setHandoffReadyUnlocked] = useState(true);

  const [timerResetKey, setTimerResetKey] = useState(0);
  const [isTimerUrgent, setIsTimerUrgent] = useState(false);
  const [inputValue, setInputValue] = useState('');
  const [isValidating, setIsValidating] = useState(false);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [ascendingLevel, setAscendingLevel] = useState<number | null>(null);
  const [isCardDismissedForAscent, setIsCardDismissedForAscent] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [confirmSurrenderOpen, setConfirmSurrenderOpen] = useState(false);
  const [shakeTrigger, setShakeTrigger] = useState(0);
  const isFormShaking = useShakeAnimation(shakeTrigger);
  const isDesktopLg = useIsDesktopLg();

  const [usedAnswers, setUsedAnswers] = useState<VersusUsedAnswerRecord[]>([]);
  const [outcomes, setOutcomes] = useState<VersusFloorOutcome[]>([]);
  const [attemptsOnLevel, setAttemptsOnLevel] = useState(0);
  const [feedback, setFeedback] = useState<FeedbackState>({ type: 'idle' });
  const [lastClearedRecap, setLastClearedRecap] = useState<{
    level: number;
    team: VersusTeam;
    answer: string;
    points: number;
  } | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);
  const pauseDialogRef = useRef<HTMLDivElement | null>(null);
  const { isKeyboardOpen, keyboardInset, ensureFormVisible } = useMobileKeyboardViewport(formRef);
  const refocusAfterValidationRef = useRef<'none' | 'focus' | 'select'>('none');
  const readyBtnRef = useRef<HTMLButtonElement | null>(null);
  const remainingMsRef = useRef<number>(QUESTION_TIME_LIMIT_SECONDS * 1000);
  const finishedRef = useRef(false);
  const transitionTimeoutRef = useRef<number | null>(null);
  const ascentTimeoutRef = useRef<number | null>(null);
  const handoffDebounceRef = useRef<number | null>(null);
  const prefetchInFlightRef = useRef(false);
  const runSessionRef = useRef(0);
  const questionsRef = useRef<TowerQuestion[]>([]);
  const usedAnswersRef = useRef<VersusUsedAnswerRecord[]>([]);

  questionsRef.current = questions;
  usedAnswersRef.current = usedAnswers;

  const resetFloorTimer = useCallback(() => {
    remainingMsRef.current = QUESTION_TIME_LIMIT_SECONDS * 1000;
    setIsTimerUrgent(false);
    setTimerResetKey((k) => k + 1);
  }, []);

  const getTeamName = useCallback(
    (team: VersusTeam) => (team === 'red' ? redName : blueName),
    [redName, blueName]
  );

  const getTeamShortTag = (team: VersusTeam) =>
    team === 'red' ? 'ROJO' : 'AZUL';

  const handleClosePause = useCallback(() => {
    setIsPaused(false);
  }, []);

  useDialogFocusTrap({
    isOpen: isPaused,
    containerRef: pauseDialogRef,
    onClose: handleClosePause,
  });

  // Mirror pause state to parent
  useEffect(() => {
    onPauseStateChange(isPaused);
  }, [isPaused, onPauseStateChange]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (transitionTimeoutRef.current !== null) {
        window.clearTimeout(transitionTimeoutRef.current);
      }
      if (ascentTimeoutRef.current !== null) {
        window.clearTimeout(ascentTimeoutRef.current);
      }
      if (handoffDebounceRef.current !== null) {
        window.clearTimeout(handoffDebounceRef.current);
      }
    };
  }, []);

  // Initialize Versus Duel (6 instant local seed floors)
  useEffect(() => {
    runSessionRef.current += 1;
    finishedRef.current = false;
    prefetchInFlightRef.current = false;
    refocusAfterValidationRef.current = 'none';

    if (transitionTimeoutRef.current !== null) {
      window.clearTimeout(transitionTimeoutRef.current);
      transitionTimeoutRef.current = null;
    }
    if (handoffDebounceRef.current !== null) {
      window.clearTimeout(handoffDebounceRef.current);
      handoffDebounceRef.current = null;
    }

    const recentIds = loadRecentQuestionIds(topic.id);
    const { seedQuestions } = buildInfiniteSeedQuestions(topic.id, recentIds);
    questionsRef.current = seedQuestions;
    setQuestions(seedQuestions);
    recordRecentQuestions(
      topic.id,
      seedQuestions.map((q) => q.prompt)
    );

    setCurrentIndex(0);
    setActiveTeam(startingTeam);
    setPhase('intro');
    setHandoffReadyUnlocked(true);
    resetFloorTimer();
    setInputValue('');
    setUsedAnswers([]);
    setOutcomes([]);
    setAttemptsOnLevel(0);
    setFeedback({ type: 'idle' });
    setLastClearedRecap(null);
    setIsValidating(false);
    setIsTransitioning(false);
    setIsPrefetching(false);
    setAscendingLevel(null);
    setIsPaused(false);
  }, [topic.id, runKey, startingTeam, resetFloorTimer]);

  // Local predictive Floor 7 after Floor 6 + background AI prefetch strictly for Floors 8+
  useEffect(() => {
    if (finishedRef.current || prefetchInFlightRef.current) return;
    if (questions.length === 0) return;

    // Floors 1–6 come from seedQuestions; Floor 7 is selected synchronously in handleSubmit
    // the instant Floor 6 is sealed (safety net only when entering Floor 7).
    if (questions.length < LOCAL_BANK_MAX_FLOOR) {
      if (currentIndex < 6) return;
      const floor7 = selectPredictiveFloor7Question({
        topicId: topic.id,
        usedAnswers: usedAnswersRef.current,
        askedPrompts: questions.map((q) => q.prompt),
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
      return;
    }

    // Do not call AI until Floor 6 is completed and players enter Floor 7
    if (currentIndex < 6) return;

    const targetBufferEnd = currentIndex + 4;
    if (questions.length >= targetBufferEnd) return;

    const sessionId = runSessionRef.current;
    const startLevel = questions.length + 1;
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
        if (runSessionRef.current !== sessionId || finishedRef.current) return;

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
    questions,
    currentIndex,
    usedAnswers.length,
    topic.id,
    settings.useAiGeneration,
    isPrefetching,
  ]);

  const currentQuestion = questions[currentIndex] ?? null;
  const waitingForNextFloor = !currentQuestion;

  // Focus input when entering active turn (desktop fine-pointer devices only) or
  // restore focus after a rejected submission once disabled clears in DOM
  useEffect(() => {
    if (
      phase === 'active' &&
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
    phase,
    waitingForNextFloor,
    isPaused,
    isTransitioning,
    isValidating,
    currentIndex,
  ]);

  // Focus ready button during handoff once debounce unlocks (desktop fine-pointer only)
  useEffect(() => {
    if (
      phase === 'handoff' &&
      handoffReadyUnlocked &&
      !isPaused &&
      !isCoarsePointerDevice()
    ) {
      readyBtnRef.current?.focus();
    }
  }, [phase, handoffReadyUnlocked, isPaused]);

  const handleStartTurn = useCallback(() => {
    if (phase !== 'handoff' || !handoffReadyUnlocked || isPaused) return;
    soundEngine.play('turnSwap');
    resetFloorTimer();
    setFeedback({ type: 'idle' });
    setInputValue('');
    setAttemptsOnLevel(0);
    setPhase('active');
  }, [phase, handoffReadyUnlocked, isPaused, resetFloorTimer]);

  // Keyboard shortcut: Enter/Space starts turn from handoff (after debounce) and Escape pauses
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (finishedRef.current || phase === 'intro') return;
      if (event.key === 'Escape' && !isPaused) {
        event.preventDefault();
        setIsPaused(true);
        return;
      }
      if (
        phase === 'handoff' &&
        handoffReadyUnlocked &&
        !isPaused &&
        (event.key === 'Enter' || event.key === ' ')
      ) {
        const tag = (event.target as HTMLElement | null)?.tagName;
        if (tag !== 'BUTTON') {
          event.preventDefault();
          handleStartTurn();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, handoffReadyUnlocked, isPaused, handleStartTurn]);

  const finalizeDuel = useCallback(
    (
      loserTeam: VersusTeam,
      finishReason: 'timeout' | 'forfeit',
      recordedOutcomes: VersusFloorOutcome[],
      decisiveQuestion: TowerQuestion | null
    ) => {
      if (finishedRef.current) return;
      finishedRef.current = true;

      const winnerTeam: VersusTeam = loserTeam === 'red' ? 'blue' : 'red';
      const sortedOutcomes = [...recordedOutcomes].sort(
        (a, b) => a.level - b.level
      );

      let redScore = 0;
      let blueScore = 0;
      let redFloorsCleared = 0;
      let blueFloorsCleared = 0;
      let redFastestSeconds: number | null = null;
      let blueFastestSeconds: number | null = null;

      for (const o of sortedOutcomes) {
        if (o.status !== 'completed') continue;
        if (o.team === 'red') {
          redScore += o.totalPoints;
          redFloorsCleared += 1;
          redFastestSeconds =
            redFastestSeconds === null
              ? o.timeUsedSeconds
              : Math.min(redFastestSeconds, o.timeUsedSeconds);
        } else {
          blueScore += o.totalPoints;
          blueFloorsCleared += 1;
          blueFastestSeconds =
            blueFastestSeconds === null
              ? o.timeUsedSeconds
              : Math.min(blueFastestSeconds, o.timeUsedSeconds);
        }
      }

      // Compute unused valid reference answers for the decisive floor reveal
      const usedSet = new Set(usedAnswersRef.current.map((u) => u.canonicalId));
      const validPool = decisiveQuestion
        ? decisiveQuestion.knownAnswers
            .filter((k) => !usedSet.has(k.canonicalId))
            .map((k) => k.canonicalName)
        : [];
      const fallbackPool =
        validPool.length > 0
          ? validPool
          : decisiveQuestion?.obviousAnswers ?? [];
      const decisiveValidAnswers = Array.from(new Set(fallbackPool)).slice(0, 4);

      const summary: VersusMatchSummary = {
        topicId: topic.id,
        topicName: topic.name,
        topicMode: topic.mode,
        topicSource,
        redName,
        blueName,
        redAvatarId,
        blueAvatarId,
        winnerTeam,
        loserTeam,
        finishReason,
        decisiveFloor: decisiveQuestion?.level ?? currentIndex + 1,
        decisivePrompt: decisiveQuestion?.prompt ?? '',
        decisiveValidAnswers,
        redScore,
        blueScore,
        redFloorsCleared,
        blueFloorsCleared,
        redFastestSeconds,
        blueFastestSeconds,
        outcomes: sortedOutcomes,
        playedAt: new Date().toISOString(),
      };

      onFinish(summary);
    },
    [
      blueAvatarId,
      blueName,
      currentIndex,
      onFinish,
      redAvatarId,
      redName,
      topic.id,
      topic.mode,
      topic.name,
      topicSource,
    ]
  );

  // Sudden death timeout on active team
  const handleTimeout = useCallback(() => {
    if (!currentQuestion || isTransitioning || finishedRef.current) return;

    soundEngine.play('timeout');
    setIsTransitioning(true);

    const winnerTeam: VersusTeam = activeTeam === 'red' ? 'blue' : 'red';
    setFeedback({
      type: 'timeout',
      message: `¡Tiempo agotado para ${getTeamName(activeTeam)}! Victoria para ${getTeamName(winnerTeam)}.`,
    });

    const failedOutcome: VersusFloorOutcome = {
      level: currentQuestion.level,
      team: activeTeam,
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
      finalizeDuel(activeTeam, 'timeout', nextOutcomes, currentQuestion);
    }, 950);
  }, [
    activeTeam,
    attemptsOnLevel,
    currentQuestion,
    finalizeDuel,
    getTeamName,
    isTransitioning,
    outcomes,
  ]);


  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (
      phase !== 'active' ||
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
      setFeedback({ type: 'error', message: verdict.reason });
      return;
    }

    if (verdict.alreadyUsed) {
      soundEngine.play('duplicate');
      refocusAfterValidationRef.current = 'select';
      // Identify exactly which team and floor sealed this answer
      const matchedRecord =
        usedAnswers.find(
          (u) =>
            u.canonicalId &&
            verdict.canonicalId &&
            u.canonicalId === verdict.canonicalId
        ) ??
        (findUsedCollision(trimmed, usedAnswers) as
          | VersusUsedAnswerRecord
          | null);

      const dupMessage = matchedRecord
        ? `«${matchedRecord.canonicalName}» ya fue sellada por ${getTeamName(matchedRecord.team)} (${getTeamShortTag(matchedRecord.team)}) en el piso ${matchedRecord.level}.`
        : verdict.reason;

      setFeedback({
        type: 'duplicate',
        message: dupMessage,
      });
      setShakeTrigger((n) => n + 1);
      return;
    }

    if (!verdict.isValid) {
      soundEngine.play('incorrect');
      refocusAfterValidationRef.current = 'select';
      setFeedback({ type: 'invalid', message: verdict.reason });
      setShakeTrigger((n) => n + 1);
      return;
    }

    refocusAfterValidationRef.current = 'none';

    // Valid answer! Seal it for BOTH teams and advance to rival's handoff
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

    const newUsedRecord: VersusUsedAnswerRecord = {
      level: currentQuestion.level,
      team: activeTeam,
      canonicalId: verdict.canonicalId,
      canonicalName: verdict.canonicalAnswer,
      rawInput: trimmed,
      aliases: knownEntry?.aliases ?? [],
      questionPrompt: currentQuestion.prompt,
    };

    const nextUsed = [...usedAnswers, newUsedRecord];
    usedAnswersRef.current = nextUsed;
    setUsedAnswers(nextUsed);

    // Immediately select predictive local Floor 7 once Floor 6 is sealed
    if (currentQuestion.level === 6) {
      const firstSix = questionsRef.current.slice(0, 6);
      const floor7 = selectPredictiveFloor7Question({
        topicId: topic.id,
        usedAnswers: nextUsed,
        askedPrompts: firstSix.map((q) => q.prompt),
        askedQuestions: firstSix,
        alreadyTargetedIds: [],
      });
      setQuestions((prev) => {
        const merged = [
          ...prev.filter((q) => q.level !== LOCAL_BANK_MAX_FLOOR),
          floor7,
        ].sort((a, b) => a.level - b.level);
        questionsRef.current = merged;
        return merged;
      });
      recordRecentQuestions(topic.id, [floor7.prompt]);
    }

    const completedOutcome: VersusFloorOutcome = {
      level: currentQuestion.level,
      team: activeTeam,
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
    setInputValue(verdict.canonicalAnswer);
    setFeedback({
      type: 'accepted',
      message: verdict.canonicalAnswer,
      points: scoreBreakdown.totalPoints,
    });
    soundEngine.play('correct');

    const clearedBy = activeTeam;
    const clearedLevel = currentQuestion.level;
    const nextTeam: VersusTeam = activeTeam === 'red' ? 'blue' : 'red';

    transitionTimeoutRef.current = window.setTimeout(() => {
      setIsCardDismissedForAscent(true);
      setAscendingLevel(clearedLevel);
      ascentTimeoutRef.current = window.setTimeout(() => {
        soundEngine.play('levelUp');
        setLastClearedRecap({
          level: clearedLevel,
          team: clearedBy,
          answer: verdict.canonicalAnswer,
          points: scoreBreakdown.totalPoints,
        });
        setCurrentIndex((prev) => prev + 1);
        setActiveTeam(nextTeam);
        resetFloorTimer();
        setInputValue('');
        setAttemptsOnLevel(0);
        setFeedback({ type: 'idle' });
        setAscendingLevel(null);
        setIsCardDismissedForAscent(false);
        setIsTransitioning(false);
        setPhase('handoff');
        setHandoffReadyUnlocked(false);
        handoffDebounceRef.current = window.setTimeout(() => {
          setHandoffReadyUnlocked(true);
        }, 260);
      }, 1050);
    }, 950);
  };

  const handleForfeit = () => {
    setIsPaused(false);
    const alreadyRecorded =
      currentQuestion &&
      outcomes.some((o) => o.level === currentQuestion.level);
    const remainingSec = Math.ceil(remainingMsRef.current / 1000);
    const finalOutcomes: VersusFloorOutcome[] =
      currentQuestion && !alreadyRecorded
        ? [
            ...outcomes,
            {
              level: currentQuestion.level,
              team: activeTeam,
              prompt: currentQuestion.prompt,
              difficulty: currentQuestion.difficulty,
              status: 'failed',
              timeUsedSeconds:
                phase === 'active'
                  ? Math.max(1, QUESTION_TIME_LIMIT_SECONDS - remainingSec)
                  : 0,
              timeRemainingSeconds: remainingSec,
              basePoints: 0,
              speedBonus: 0,
              totalPoints: 0,
              attempts: attemptsOnLevel,
            },
          ]
        : outcomes;
    finalizeDuel(activeTeam, 'forfeit', finalOutcomes, currentQuestion);
  };

  const redFloorsCleared = useMemo(
    () =>
      outcomes.filter((o) => o.status === 'completed' && o.team === 'red')
        .length,
    [outcomes]
  );
  const blueFloorsCleared = useMemo(
    () =>
      outcomes.filter((o) => o.status === 'completed' && o.team === 'blue')
        .length,
    [outcomes]
  );
  const completedTotal = redFloorsCleared + blueFloorsCleared;

  const activeFloorNumber = currentIndex + 1;
  const activeTrapTier = getInfiniteTrapTier(activeFloorNumber);
  const isRedTurn = activeTeam === 'red';

  const displayedUsedAnswers = useMemo(
    () => [...usedAnswers].reverse(),
    [usedAnswers]
  );

  const isTimerRunning =
    phase === 'active' &&
    !waitingForNextFloor &&
    !isPaused &&
    !isValidating &&
    !isTransitioning &&
    Boolean(currentQuestion) &&
    !finishedRef.current;

  const suppressUrgent =
    phase !== 'active' || isTransitioning || waitingForNextFloor;
  const isUrgent = isTimerUrgent && !suppressUrgent;

  const activeTeamName = getTeamName(activeTeam);
  const activeTeamTag = getTeamShortTag(activeTeam);
  const isRedTurnEarly = activeTeam === 'red';

  const countdownHeaderLeft = useMemo(
    () => (
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <PixelIcon name={isRedTurnEarly ? 'flame' : 'shield'} size={18} />
          <span
            data-testid="versus-active-team-badge"
            className={`font-pixel-title text-xs sm:text-sm px-text-shadow truncate ${
              isRedTurnEarly ? 'text-[#F2ACA6]' : 'text-[#77D8D5]'
            }`}
          >
            TURNO {activeTeamTag} · {activeTeamName.toUpperCase()}
          </span>
        </div>
        <p className="mt-1 font-pixel-hud text-lg leading-none text-[#D8CCB6] uppercase">
          PISO {activeFloorNumber} ·{' '}
          {currentQuestion?.difficulty ??
            getDifficultyForLevel(activeFloorNumber)}
        </p>
      </div>
    ),
    [
      isRedTurnEarly,
      activeTeamTag,
      activeTeamName,
      activeFloorNumber,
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

  const versusLocalParticipants: TowerSceneParticipant[] = useMemo(
    () => [
      {
        id: 'red',
        name: redName,
        avatarId: redAvatarId,
        floor: activeTeam === 'red' && ascendingLevel !== null ? ascendingLevel + 1 : activeFloorNumber,
        ascendingFromFloor: activeTeam === 'red' ? ascendingLevel : null,
        ascentTriggerKey: activeTeam === 'red' ? (ascendingLevel ?? 0) : 0,
        isLocal: activeTeam === 'red',
        accentHex: '#E15759',
      },
      {
        id: 'blue',
        name: blueName,
        avatarId: blueAvatarId,
        floor: activeTeam === 'blue' && ascendingLevel !== null ? ascendingLevel + 1 : activeFloorNumber,
        ascendingFromFloor: activeTeam === 'blue' ? ascendingLevel : null,
        ascentTriggerKey: activeTeam === 'blue' ? (ascendingLevel ?? 0) : 0,
        isLocal: activeTeam === 'blue',
        accentHex: '#39B9D0',
      },
    ],
    [redName, blueName, redAvatarId, blueAvatarId, activeTeam, ascendingLevel, activeFloorNumber]
  );

  const versusSealedItems: SealedAnswerItem[] = useMemo(
    () =>
      usedAnswers.map((item) => ({
        key: `${item.level}-${item.canonicalId}`,
        canonicalName: item.canonicalName,
        floor: item.level,
        tagLabel: item.team === 'red' ? 'ROJO' : 'AZUL',
        tagColorHex: item.team === 'red' ? '#F2ACA6' : '#77D8D5',
      })),
    [usedAnswers]
  );

  if (phase === 'intro') {
    return (
      <TowerCinematicIntro
        topicId={topic.id}
        topic={topic}
        mode="infinite"
        modeLabel="Duelo Versus"
        source={topicSource}
        participants={versusLocalParticipants.map((p) => ({ ...p, floor: 1, ascendingFromFloor: null }))}
        starterNote={`Empieza: ${getTeamName(startingTeam)}`}
        onComplete={() => setPhase('handoff')}
      />
    );
  }

  return (
    <div className="app-screen-shell relative h-[100dvh] w-full overflow-hidden bg-[#101426] text-[#F2E8D5] flex flex-col">
      {/* Shared Monumental 2-Lane TowerScene (Always mounted & independent of mobile virtual keyboard!) */}
      <div className="absolute inset-0 z-0">
        <TowerScene
          topicId={topic.id}
          mode="infinite"
          participants={versusLocalParticipants}
          focusFloor={ascendingLevel !== null ? ascendingLevel + 1 : activeFloorNumber}
          cameraMode="zoom"
          layout="stage"
          showBackdrop
          dimmed={!isCardDismissedForAscent}
          isUrgent={isUrgent}
          testId="versus-local-tower-scene"
        />
      </div>

      {/* Top Versus HUD Bar */}
      <header className="safe-top-bar relative z-10 border-b-4 border-[#080B16] bg-[#151B32]/95 px-3.5 py-2 sm:px-8 sm:py-2.5">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          {/* Topic + Floor */}
          <div className="min-w-0 flex items-center gap-2.5">
            <div className="rpg-inset hidden sm:flex h-10 w-10 shrink-0 items-center justify-center">
              <TopicPixelIcon topicId={topic.id} size={24} />
            </div>
            <PixelIcon name="swords" size={18} />
            <span className="font-pixel-body text-base sm:text-lg font-bold text-[#F2E8D5] truncate px-text-shadow">
              {topic.name}
            </span>
            <span aria-hidden="true" className="text-[#8993A8]">
              ·
            </span>
            <span
              data-testid="versus-hud-floor"
              className="font-pixel-hud text-xl sm:text-2xl leading-none text-[#F0C66A] whitespace-nowrap"
            >
              PISO {activeFloorNumber}
            </span>
          </div>

          {/* Compact Live Duel Score Strip + Controls */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <div className="rpg-inset hidden md:flex items-center gap-2.5 px-3 py-1 font-pixel-hud text-xl leading-none">
              <span
                className={
                  isRedTurn
                    ? 'text-[#F2ACA6] underline decoration-2 underline-offset-4'
                    : 'text-[#D87872]/80'
                }
              >
                ROJO {redFloorsCleared}
              </span>
              <span className="text-[#8993A8]">VS</span>
              <span
                className={
                  !isRedTurn
                    ? 'text-[#77D8D5] underline decoration-2 underline-offset-4'
                    : 'text-[#39B9D0]/80'
                }
              >
                {blueFloorsCleared} AZUL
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
              data-testid="versus-pause-btn"
              onClick={() => setIsPaused(true)}
              aria-label="Pausar duelo"
              className="rpg-btn rpg-btn-slate h-11 w-11 p-0"
            >
              <PixelIcon name="pause" size={18} />
            </button>
          </div>
        </div>
      </header>

      {/* Main Versus Arena */}
      <main
        className="keyboard-safe-main landscape-compact-main relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col justify-start lg:justify-center px-3.5 py-3 sm:px-8 sm:py-6"
        style={
          !isDesktopLg && isKeyboardOpen
            ? { paddingBottom: `${Math.max(16, keyboardInset + 10)}px` }
            : undefined
        }
      >
        <p role="status" aria-live="polite" className="sr-only">
          {phase === 'handoff'
            ? `Pase de turno: ${getTeamName(activeTeam)}, piso ${activeFloorNumber}.`
            : currentQuestion
              ? `Turno de ${getTeamName(activeTeam)}, piso ${activeFloorNumber}, dificultad ${currentQuestion.difficulty}.`
              : ''}
        </p>
        {!isCardDismissedForAscent && (
        <div className="flex w-full flex-col gap-3 sm:gap-4 lg:flex-row lg:items-end lg:justify-between">

          {/* LEFT PROTAGONIST STAGE: Either Turn Handoff Interstitial OR Active Turn */}
          {phase === 'handoff' ? (
            <section
              data-testid="versus-handoff-panel"
              aria-label="Pase de turno"
              className={`flex flex-col justify-between p-4 sm:p-7 ${
                isRedTurn ? 'rpg-panel-red' : 'rpg-panel-blue'
              }`}
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span
                    className={`inline-flex items-center gap-2 font-pixel-hud text-xl tracking-[0.14em] uppercase ${
                      isRedTurn ? 'text-[#F2ACA6]' : 'text-[#77D8D5]'
                    }`}
                  >
                    <PixelIcon name={isRedTurn ? 'flame' : 'shield'} size={18} />
                    PASE DE TURNO · BANDO {getTeamShortTag(activeTeam)}
                  </span>

                  <span className="rpg-inset px-3 py-1 font-pixel-hud text-xl leading-none text-[#F0C66A]">
                    PISO {activeFloorNumber} ·{' '}
                    {getInfiniteTierLabel(activeTrapTier).toUpperCase()}
                  </span>
                </div>

                {/* Previous floor recap if Floor > 1 */}
                {lastClearedRecap && (
                  <div className="rpg-inset mt-5 flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
                    <span className="font-pixel-body text-[#D8CCB6]">
                      Piso {lastClearedRecap.level} sellado por{' '}
                      <strong
                        className={
                          lastClearedRecap.team === 'red'
                            ? 'text-[#F2ACA6]'
                            : 'text-[#77D8D5]'
                        }
                      >
                        {getTeamName(lastClearedRecap.team)} (
                        {getTeamShortTag(lastClearedRecap.team)})
                      </strong>
                      :{' '}
                      <strong className="text-[#F2E8D5]">
                        {lastClearedRecap.answer}
                      </strong>
                    </span>
                    <span className="font-pixel-hud text-xl leading-none text-[#F0C66A]">
                      +{lastClearedRecap.points} PTS
                    </span>
                  </div>
                )}

                <div className="my-7 text-center sm:my-9">
                  <div
                    className={`rpg-inset mx-auto flex h-16 w-16 items-center justify-center ${
                      isRedTurn ? 'border-[#D87872]' : 'border-[#39B9D0]'
                    }`}
                  >
                    <PixelIcon
                      name={isRedTurn ? 'flame' : 'shield'}
                      size={36}
                    />
                  </div>

                  <p
                    className={`mt-4 font-pixel-hud text-2xl tracking-[0.14em] uppercase ${
                      isRedTurn ? 'text-[#F2ACA6]' : 'text-[#77D8D5]'
                    }`}
                  >
                    TURNO DEL EQUIPO {getTeamShortTag(activeTeam)}
                  </p>

                  <h1
                    data-testid="versus-handoff-team-name"
                    className="mt-2 font-pixel-title text-xl sm:text-2xl lg:text-3xl leading-[1.35] text-[#FFFDF7] px-text-shadow-lg"
                  >
                    {getTeamName(activeTeam).toUpperCase()}
                  </h1>

                  <p className="mx-auto mt-3 max-w-md font-pixel-body text-sm sm:text-base text-[#D8CCB6]">
                    Pasa el dispositivo al{' '}
                    <strong className="text-[#FFFDF7]">
                      {getTeamName(activeTeam)}
                    </strong>
                    . La pregunta del piso {activeFloorNumber} permanecerá oculta y el reloj de 30 segundos está en pausa hasta que estén listos.
                  </p>
                </div>
              </div>

              <div className="flex flex-col items-center gap-3">
                <button
                  ref={readyBtnRef}
                  type="button"
                  data-testid="versus-ready-btn"
                  disabled={!handoffReadyUnlocked}
                  onClick={handleStartTurn}
                  className="rpg-btn rpg-btn-gold min-h-[56px] w-full max-w-md px-6 py-2 font-pixel-title text-xs sm:text-sm tracking-wider disabled:opacity-60"
                >
                  <PixelIcon
                    name="play"
                    size={18}
                    paletteOverrides={PLAY_ICON_DARK_OVERRIDES}
                  />
                  LISTO, EMPEZAR TURNO
                </button>
                <span className="font-pixel-body text-xs text-[#AEBAD0]">
                  También puedes pulsar Enter o Espacio para revelar el piso {activeFloorNumber}.
                </span>
              </div>
            </section>
          ) : (
            <section
              aria-label="Turno activo del duelo"
              className={`flex flex-col p-3.5 sm:p-6 lg:p-7 ${
                isRedTurn ? 'rpg-panel-red' : 'rpg-panel-blue'
              }`}
            >
              {/* Active Team Banner + Isolated 30s Countdown */}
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
                  isRedTurn ? 'text-[#F2ACA6]' : 'text-[#77D8D5]'
                }
                barTheme={isRedTurn ? 'versus-red' : 'versus-blue'}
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
                    Analizando las respuestas selladas por ambos equipos. El reloj está pausado.
                  </p>
                </div>
              ) : currentQuestion ? (
                <>
                  {/* Question Box */}
                  <div className="rpg-inset landscape-compact-question mt-3 mb-3.5 sm:mt-5 sm:mb-5 min-h-[76px] sm:min-h-[112px] lg:min-h-[128px] flex items-center px-3.5 py-3 sm:px-5 sm:py-5">
                    <h1
                      data-testid="question-prompt"
                      className="font-pixel-body text-[18px] sm:text-[24px] lg:text-[26px] font-bold leading-[1.35] sm:leading-[1.42] text-[#FFFDF7]"
                    >
                      {currentQuestion.prompt}
                    </h1>
                  </div>

                  {/* Answer Form */}
                  <form
                    ref={formRef}
                    onSubmit={handleSubmit}
                    className={`keyboard-scroll-target ${isFormShaking ? 'animate-shake' : ''}`.trim()}
                  >
                    <label htmlFor="versus-answer-input" className="sr-only">
                      Respuesta de {getTeamName(activeTeam)} para el piso{' '}
                      {currentQuestion.level}
                    </label>
                    <div className="flex flex-col gap-2.5 sm:gap-3 sm:flex-row">
                      <input
                        ref={inputRef}
                        id="versus-answer-input"
                        data-testid="versus-answer-input"
                        data-correct={feedback.type === 'accepted' ? 'true' : 'false'}
                        type="text"
                        enterKeyHint="send"
                        autoComplete="off"
                        autoCorrect="off"
                        spellCheck={false}
                        readOnly={feedback.type === 'accepted'}
                        disabled={isValidating || (isTransitioning && feedback.type !== 'accepted') || isPaused}
                        aria-invalid={isInputInvalid || undefined}
                        aria-describedby="versus-feedback-banner"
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
                        placeholder={`Respuesta de ${getTeamName(activeTeam)}...`}
                        className={`min-h-[48px] sm:min-h-[52px] flex-1 px-3.5 sm:px-4 py-2.5 text-base sm:text-lg font-semibold transition-colors duration-200 disabled:opacity-60 ${
                          feedback.type === 'accepted'
                            ? 'border-2 border-[#166534] bg-[#86EFAC] font-bold text-[#080B16] shadow-[inset_2px_2px_0_rgba(255,255,255,0.45)]'
                            : `rpg-input ${inputStateClass}`
                        }`}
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
                    <div className="mt-1.5 flex justify-end">
                      <button
                        type="button"
                        data-testid="versus-local-surrender-btn"
                        disabled={isValidating || isTransitioning || isPaused}
                        onClick={() => setConfirmSurrenderOpen(true)}
                        className="px-1 py-0.5 font-pixel-title text-[11px] uppercase tracking-wider text-[#F2ACA6] transition-colors hover:text-[#FF7A7A] disabled:opacity-40"
                      >
                        Rendirse
                      </button>
                    </div>
                  </form>

                  {/* Mobile Compact Selladas Toggle + Error/Duplicate Feedback ONLY (accepted shows exclusively in green input!) */}
                  {!isDesktopLg && (
                    <div className="mt-2 flex justify-end">
                      <TowerSealedAnswersWidget
                        items={versusSealedItems}
                        variant="mobile"
                        isKeyboardOpen={isKeyboardOpen}
                      />
                    </div>
                  )}
                  {feedback.type !== 'idle' && feedback.type !== 'accepted' && (
                    <div
                      id="versus-feedback-banner"
                      aria-live="polite"
                      className="mt-2.5 flex items-center"
                    >

                    {feedback.type === 'invalid' && (
                      <div className="rpg-panel-coral flex w-full items-center gap-2.5 px-4 py-2.5 font-pixel-body text-sm sm:text-base font-medium text-[#F2ACA6]">
                        <PixelIcon name="cross" size={18} />
                        <span>{feedback.message}</span>
                      </div>
                    )}

                    {feedback.type === 'duplicate' && (
                      <div
                        data-testid="versus-duplicate-banner"
                        className="rpg-panel-gold flex w-full items-center gap-2.5 px-4 py-2.5 font-pixel-body text-sm sm:text-base font-medium text-[#FCE6A6]"
                      >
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
                    </div>
                  )}
                </>
              ) : null}
            </section>
          )}

          {/* DESKTOP RIGHT PANEL: Shared RESPUESTAS SELLADAS */}
          {isDesktopLg && (
            <div data-testid="versus-used-answers-list">
              <TowerSealedAnswersWidget
                items={versusSealedItems}
                variant="desktop"
                emptyLabel="Aún no hay respuestas selladas. Todo lo que acierte Rojo o Azul quedará bloqueado aquí."
              />
            </div>
          )}
        </div>
        )}
      </main>

      {/* Versus Pause Modal */}
      {isPaused && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsPaused(false);
          }}
          className="modal-viewport-overlay fixed inset-x-0 z-50 flex items-start sm:items-center justify-center bg-[#080B16]/82 p-4 overflow-y-auto"
        >
          <div
            ref={pauseDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="versus-pause-title"
            tabIndex={-1}
            className="rpg-panel my-auto w-full max-w-sm p-5 sm:p-6"
          >
            <h2
              id="versus-pause-title"
              className="font-pixel-title text-base sm:text-lg text-[#F0C66A] px-text-shadow"
            >
              DUELO EN PAUSA
            </h2>
            <p className="mt-2 font-pixel-hud text-xl text-[#D8CCB6]">
              {topic.name.toUpperCase()} · PISO {activeFloorNumber} · TURNO{' '}
              {getTeamShortTag(activeTeam)}
            </p>

            <div className="mt-6 flex flex-col gap-3">
              <button
                type="button"
                onClick={() => setIsPaused(false)}
                className="rpg-btn rpg-btn-gold min-h-[48px] w-full py-2 font-pixel-title text-xs tracking-wider"
              >
                <PixelIcon
                  name="play"
                  size={16}
                  paletteOverrides={{
                    y: '#101426',
                    g: '#101426',
                    O: '#080B16',
                    d: '#101426',
                  }}
                />
                REANUDAR
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsPaused(false);
                  onRestartDuel();
                }}
                className="rpg-btn rpg-btn-slate min-h-[44px] w-full py-2 font-pixel-body text-base font-bold"
              >
                <PixelIcon name="restart" size={16} />
                Reiniciar duelo
              </button>

              <div className="mt-1 border-t-2 border-[#394D70] pt-3 flex flex-col gap-2.5">
                <button
                  type="button"
                  data-testid="versus-forfeit-btn"
                  onClick={handleForfeit}
                  className="rpg-btn rpg-btn-red min-h-[44px] w-full py-2 font-pixel-body text-base font-bold"
                >
                  <PixelIcon name="flag" size={16} />
                  Rendirse ({getTeamName(activeTeam)})
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsPaused(false);
                    onExitToSetup();
                  }}
                  className="rpg-btn rpg-btn-slate min-h-[44px] w-full py-2 font-pixel-body text-base font-bold"
                >
                  <PixelIcon name="arrowLeft" size={16} />
                  Salir a equipos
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
          data-testid="versus-local-surrender-confirm-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#080B16]/80 px-4"
        >
          <div className="rpg-panel max-w-md border-[#E15759] bg-[#151B32] p-5 text-center">
            <h2 className="font-pixel-title text-sm text-[#F2ACA6]">
              ¿SEGURO QUE QUIERES RENDIRTE?
            </h2>
            <p className="mt-2.5 font-pixel-body text-sm text-[#D8CCB6]">
              Si {getTeamName(activeTeam)} se rinde ahora, perderá el duelo de inmediato.
            </p>
            <div className="mt-4 flex justify-center gap-3">
              <button
                type="button"
                data-testid="versus-local-surrender-cancel-btn"
                onClick={() => setConfirmSurrenderOpen(false)}
                className="rpg-btn rpg-btn-slate px-4 py-2 font-pixel-title text-xs"
              >
                CANCELAR
              </button>
              <button
                type="button"
                data-testid="versus-local-surrender-confirm-btn"
                onClick={() => {
                  setConfirmSurrenderOpen(false);
                  handleForfeit();
                }}
                className="rpg-btn rpg-btn-danger px-4 py-2 font-pixel-title text-xs"
              >
                SÍ, RENDIRSE
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
