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
import { TopicIntroCover } from './TopicIntroCover';
import { TowerVisual, type TowerTierInfo } from './TowerVisual';

interface VersusPlayScreenProps {
  topic: TopicDefinition;
  topicSource: VersusTopicSource;
  redName: string;
  blueName: string;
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

const TIMER_SEGMENTS = Array.from(
  { length: QUESTION_TIME_LIMIT_SECONDS },
  (_, idx) => idx + 1
);

export const VersusPlayScreen: React.FC<VersusPlayScreenProps> = ({
  topic,
  topicSource,
  redName,
  blueName,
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

  const [timeLeftMs, setTimeLeftMs] = useState(
    QUESTION_TIME_LIMIT_SECONDS * 1000
  );
  const [inputValue, setInputValue] = useState('');
  const [isValidating, setIsValidating] = useState(false);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [ascendingLevel, setAscendingLevel] = useState<number | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [shakeTrigger, setShakeTrigger] = useState(0);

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
  const readyBtnRef = useRef<HTMLButtonElement | null>(null);
  const lastTickSecondRef = useRef<number>(QUESTION_TIME_LIMIT_SECONDS);
  const finishedRef = useRef(false);
  const transitionTimeoutRef = useRef<number | null>(null);
  const handoffDebounceRef = useRef<number | null>(null);
  const prefetchInFlightRef = useRef(false);
  const runSessionRef = useRef(0);
  const questionsRef = useRef<TowerQuestion[]>([]);
  const usedAnswersRef = useRef<VersusUsedAnswerRecord[]>([]);

  questionsRef.current = questions;
  usedAnswersRef.current = usedAnswers;

  const getTeamName = useCallback(
    (team: VersusTeam) => (team === 'red' ? redName : blueName),
    [redName, blueName]
  );

  const getTeamShortTag = (team: VersusTeam) =>
    team === 'red' ? 'ROJO' : 'AZUL';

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
    setTimeLeftMs(QUESTION_TIME_LIMIT_SECONDS * 1000);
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
    lastTickSecondRef.current = QUESTION_TIME_LIMIT_SECONDS;
  }, [topic.id, runKey, startingTeam]);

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

  // Focus input when entering active turn
  useEffect(() => {
    if (
      phase === 'active' &&
      !waitingForNextFloor &&
      !isPaused &&
      !isTransitioning &&
      !isValidating
    ) {
      inputRef.current?.focus();
    }
  }, [
    phase,
    waitingForNextFloor,
    isPaused,
    isTransitioning,
    isValidating,
    currentIndex,
  ]);

  // Focus ready button during handoff once debounce unlocks
  useEffect(() => {
    if (phase === 'handoff' && handoffReadyUnlocked && !isPaused) {
      readyBtnRef.current?.focus();
    }
  }, [phase, handoffReadyUnlocked, isPaused]);

  const handleStartTurn = useCallback(() => {
    if (phase !== 'handoff' || !handoffReadyUnlocked || isPaused) return;
    soundEngine.play('turnSwap');
    setTimeLeftMs(QUESTION_TIME_LIMIT_SECONDS * 1000);
    lastTickSecondRef.current = QUESTION_TIME_LIMIT_SECONDS;
    setFeedback({ type: 'idle' });
    setInputValue('');
    setAttemptsOnLevel(0);
    setPhase('active');
  }, [phase, handoffReadyUnlocked, isPaused]);

  // Keyboard shortcut: Enter/Space starts turn from handoff (after debounce) and Escape pauses
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (finishedRef.current || phase === 'intro') return;
      if (event.key === 'Escape') {
        event.preventDefault();
        setIsPaused((prev) => !prev);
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
      blueName,
      currentIndex,
      onFinish,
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

  // Real-time 30s countdown timer (ONLY ticks while phase === 'active')
  useEffect(() => {
    if (
      phase !== 'active' ||
      waitingForNextFloor ||
      isPaused ||
      isValidating ||
      isTransitioning ||
      !currentQuestion ||
      finishedRef.current
    ) {
      return;
    }

    let lastNow = performance.now();
    const intervalId = window.setInterval(() => {
      const now = performance.now();
      const delta = Math.min(now - lastNow, 250);
      lastNow = now;

      setTimeLeftMs((prev) => {
        const next = Math.max(0, prev - delta);
        const nextSec = Math.ceil(next / 1000);

        if (nextSec <= 7 && nextSec > 0 && nextSec < lastTickSecondRef.current) {
          lastTickSecondRef.current = nextSec;
          soundEngine.playCountdownTension(nextSec);
        }

        if (next <= 0) {
          window.clearInterval(intervalId);
        }
        return next;
      });
    }, 80);

    return () => window.clearInterval(intervalId);
  }, [
    phase,
    waitingForNextFloor,
    isPaused,
    isValidating,
    isTransitioning,
    currentQuestion,
  ]);

  // Trigger timeout when timer reaches 0 in active turn
  useEffect(() => {
    if (
      phase === 'active' &&
      !waitingForNextFloor &&
      !isTransitioning &&
      !finishedRef.current &&
      currentQuestion &&
      timeLeftMs <= 0
    ) {
      handleTimeout();
    }
  }, [
    phase,
    timeLeftMs,
    waitingForNextFloor,
    isTransitioning,
    currentQuestion,
    handleTimeout,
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
      setFeedback({ type: 'error', message: verdict.reason });
      inputRef.current?.focus();
      return;
    }

    if (verdict.alreadyUsed) {
      soundEngine.play('duplicate');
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
      inputRef.current?.select();
      inputRef.current?.focus();
      return;
    }

    if (!verdict.isValid) {
      soundEngine.play('incorrect');
      setFeedback({ type: 'invalid', message: verdict.reason });
      setShakeTrigger((n) => n + 1);
      inputRef.current?.select();
      inputRef.current?.focus();
      return;
    }

    // Valid answer! Seal it for BOTH teams and advance to rival's handoff
    const remainingSec = Math.ceil(timeLeftMs / 1000);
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
    setAscendingLevel(currentQuestion.level);
    setFeedback({
      type: 'accepted',
      message: `Sellada por ${getTeamName(activeTeam)}: ${verdict.canonicalAnswer}`,
      points: scoreBreakdown.totalPoints,
    });
    soundEngine.play('correct');

    const clearedBy = activeTeam;
    const clearedLevel = currentQuestion.level;
    const nextTeam: VersusTeam = activeTeam === 'red' ? 'blue' : 'red';

    transitionTimeoutRef.current = window.setTimeout(() => {
      soundEngine.play('levelUp');
      setLastClearedRecap({
        level: clearedLevel,
        team: clearedBy,
        answer: verdict.canonicalAnswer,
        points: scoreBreakdown.totalPoints,
      });
      setCurrentIndex((prev) => prev + 1);
      setActiveTeam(nextTeam);
      setTimeLeftMs(QUESTION_TIME_LIMIT_SECONDS * 1000);
      lastTickSecondRef.current = QUESTION_TIME_LIMIT_SECONDS;
      setInputValue('');
      setAttemptsOnLevel(0);
      setFeedback({ type: 'idle' });
      setAscendingLevel(null);
      setIsTransitioning(false);
      setPhase('handoff');
      setHandoffReadyUnlocked(false);
      handoffDebounceRef.current = window.setTimeout(() => {
        setHandoffReadyUnlocked(true);
      }, 260);
    }, 780);
  };

  const handleForfeit = () => {
    setIsPaused(false);
    const alreadyRecorded =
      currentQuestion &&
      outcomes.some((o) => o.level === currentQuestion.level);
    const remainingSec = Math.ceil(timeLeftMs / 1000);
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

  const towerTiers: TowerTierInfo[] = useMemo(() => {
    const outcomeMap = new Map(outcomes.map((o) => [o.level, o]));
    const windowStart = Math.max(1, activeFloorNumber - 4);
    return Array.from({ length: TOTAL_TOWER_LEVELS }, (_, idx) => {
      const level = windowStart + idx;
      const done = outcomeMap.get(level);
      let status: TowerLevelStatus = 'locked';
      if (done?.status === 'completed') status = 'completed';
      else if (done?.status === 'failed') status = 'failed';
      else if (level === activeFloorNumber) status = 'active';
      return {
        level,
        status,
        answer: done?.acceptedAnswer,
        team: done?.team ?? (level === activeFloorNumber ? activeTeam : undefined),
      };
    });
  }, [outcomes, activeFloorNumber, activeTeam]);

  const displayedUsedAnswers = useMemo(
    () => [...usedAnswers].reverse(),
    [usedAnswers]
  );

  const secondsDisplay = Math.ceil(timeLeftMs / 1000);
  const isUrgent =
    phase === 'active' &&
    secondsDisplay <= 7 &&
    !isTransitioning &&
    !waitingForNextFloor;

  const inputStateClass =
    feedback.type === 'invalid' ||
    feedback.type === 'duplicate' ||
    feedback.type === 'timeout'
      ? 'rpg-input-error'
      : feedback.type === 'accepted'
        ? 'rpg-input-accepted'
        : '';

  if (phase === 'intro') {
    return (
      <TopicIntroCover
        topic={topic}
        modeLabel="Duelo Versus"
        source={topicSource}
        starterNote={`Empieza: ${getTeamName(startingTeam)}`}
        onComplete={() => setPhase('handoff')}
      />
    );
  }

  return (
    <div className="relative min-h-screen w-full bg-[#101426] text-[#F2E8D5] flex flex-col">
      <PixelSceneBackdrop variant="arena" dimLevel="deep" />

      {/* Top Versus HUD Bar */}
      <div className="relative z-10 border-b-4 border-[#080B16] bg-[#151B32]/95 px-4 py-2.5 sm:px-8">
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
              tabIndex={-1}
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
              tabIndex={-1}
              data-testid="versus-pause-btn"
              onClick={(e) => {
                e.currentTarget.blur();
                setIsPaused(true);
              }}
              aria-label="Pausar duelo"
              className="rpg-btn rpg-btn-slate h-11 w-11 p-0"
            >
              <PixelIcon name="pause" size={18} />
            </button>
          </div>
        </div>
      </div>

      {/* Main Versus Arena */}
      <main className="relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-4 py-5 sm:px-8 sm:py-7">
        <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[minmax(0,1.42fr)_230px_minmax(240px,0.75fr)] lg:items-center lg:gap-7">
          {/* Mobile Compact Horizontal Pagoda */}
          <div className="lg:hidden">
            <TowerVisual
              tiers={towerTiers}
              variant="horizontal"
              gameMode="versus"
              topicId={topic.id}
              activeTeam={activeTeam}
              isUrgent={isUrgent}
              totalCompletedCount={completedTotal}
              ascendingLevel={ascendingLevel}
            />
          </div>

          {/* LEFT PROTAGONIST STAGE: Either Turn Handoff Interstitial OR Active Turn */}
          {phase === 'handoff' ? (
            <section
              data-testid="versus-handoff-panel"
              aria-label="Pase de turno"
              className={`flex flex-col justify-between p-6 sm:p-8 ${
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
                  className="rpg-btn rpg-btn-gold h-14 w-full max-w-md px-6 font-pixel-title text-xs sm:text-sm tracking-wider disabled:opacity-60"
                >
                  <PixelIcon
                    name="play"
                    size={18}
                    paletteOverrides={{
                      y: '#101426',
                      g: '#101426',
                      O: '#080B16',
                      d: '#101426',
                    }}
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
              className={`flex flex-col p-5 sm:p-7 ${
                isRedTurn ? 'rpg-panel-red' : 'rpg-panel-blue'
              }`}
            >
              {/* Active Team Banner + Timer Header */}
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <PixelIcon
                      name={isRedTurn ? 'flame' : 'shield'}
                      size={18}
                    />
                    <span
                      data-testid="versus-active-team-badge"
                      className={`font-pixel-title text-xs sm:text-sm px-text-shadow truncate ${
                        isRedTurn ? 'text-[#F2ACA6]' : 'text-[#77D8D5]'
                      }`}
                    >
                      TURNO {getTeamShortTag(activeTeam)} ·{' '}
                      {getTeamName(activeTeam).toUpperCase()}
                    </span>
                  </div>
                  <p className="mt-1 font-pixel-hud text-lg leading-none text-[#D8CCB6] uppercase">
                    PISO {activeFloorNumber} ·{' '}
                    {currentQuestion?.difficulty ??
                      getDifficultyForLevel(activeFloorNumber)}
                  </p>
                </div>

                {/* Prominent 30s Countdown */}
                <div
                  data-testid="countdown-timer"
                  role="timer"
                  aria-live="off"
                  className={`rpg-inset flex items-center gap-2 px-3 py-1 font-pixel-hud text-3xl sm:text-4xl leading-none shrink-0 ${
                    waitingForNextFloor
                      ? 'text-[#8993A8]'
                      : isUrgent
                        ? 'animate-px-urgent border-[#D87872]'
                        : isRedTurn
                          ? 'text-[#F2ACA6]'
                          : 'text-[#77D8D5]'
                  }`}
                >
                  <PixelIcon
                    name="clock"
                    size={20}
                    className={isUrgent ? 'animate-px-float' : ''}
                  />
                  <span>{secondsDisplay}s</span>
                </div>
              </div>

              {/* 30-Segment Pixel Progress Bar */}
              <div
                aria-hidden="true"
                className="mt-3 grid gap-[2px] border-2 border-[#080B16] bg-[#101426] p-[3px]"
                style={{
                  gridTemplateColumns: `repeat(${QUESTION_TIME_LIMIT_SECONDS}, minmax(0, 1fr))`,
                }}
              >
                {TIMER_SEGMENTS.map((seg) => {
                  const isFilled = seg <= secondsDisplay && !waitingForNextFloor;
                  let segColor = 'bg-[#151B32]';
                  if (isFilled) {
                    if (isUrgent) {
                      segColor = 'bg-[#D87872]';
                    } else if (seg <= 7) {
                      segColor = 'bg-[#F0C66A]';
                    } else {
                      segColor = isRedTurn ? 'bg-[#D87872]' : 'bg-[#39B9D0]';
                    }
                  }
                  return <span key={seg} className={`block h-2.5 ${segColor}`} />;
                })}
              </div>

              {isUrgent && (
                <p className="mt-2 text-right font-pixel-body text-xs sm:text-sm font-bold tracking-[0.12em] uppercase text-[#F2ACA6] animate-px-urgent">
                  ¡ÚLTIMOS SEGUNDOS!
                </p>
              )}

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
                  <div className="rpg-inset mt-5 mb-5 min-h-[112px] sm:min-h-[128px] flex items-center px-5 py-5">
                    <h1
                      data-testid="question-prompt"
                      className="font-pixel-body text-[21px] sm:text-[26px] font-bold leading-[1.42] text-[#FFFDF7]"
                    >
                      {currentQuestion.prompt}
                    </h1>
                  </div>

                  {/* Answer Form */}
                  <form
                    onSubmit={handleSubmit}
                    key={shakeTrigger}
                    className={
                      feedback.type === 'invalid' ||
                      feedback.type === 'duplicate'
                        ? 'animate-shake'
                        : ''
                    }
                  >
                    <label htmlFor="versus-answer-input" className="sr-only">
                      Respuesta de {getTeamName(activeTeam)} para el piso{' '}
                      {currentQuestion.level}
                    </label>
                    <div className="flex flex-col gap-3 sm:flex-row">
                      <input
                        ref={inputRef}
                        id="versus-answer-input"
                        data-testid="versus-answer-input"
                        type="text"
                        autoComplete="off"
                        autoCorrect="off"
                        spellCheck={false}
                        disabled={isValidating || isTransitioning || isPaused}
                        value={inputValue}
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
                        className={`rpg-input min-h-[54px] flex-1 px-4 py-3 text-lg sm:text-xl font-semibold disabled:opacity-60 ${inputStateClass}`}
                      />

                      <button
                        type="submit"
                        disabled={isValidating || isTransitioning || isPaused}
                        className="rpg-btn rpg-btn-gold min-h-[52px] px-5 py-3 font-pixel-title text-xs sm:text-sm tracking-wider shrink-0"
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

                  {/* Feedback Banner */}
                  <div
                    aria-live="polite"
                    className="mt-4 min-h-[48px] flex items-center"
                  >
                    {feedback.type === 'accepted' && (
                      <div className="rpg-panel-green flex w-full items-center justify-between gap-3 px-4 py-2.5 text-sm sm:text-base">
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

                    {feedback.type === 'idle' && (
                      <p className="font-pixel-body text-sm leading-relaxed text-[#E6DEC9]">
                        Sella una respuesta válida para pasar la presión al rival. Ningún equipo puede repetir respuestas ya selladas.
                      </p>
                    )}
                  </div>
                </>
              ) : null}
            </section>
          )}

          {/* CENTER SPINE (Desktop): Shared Color-Coded Pagoda Tower */}
          <div className="hidden lg:flex lg:justify-center">
            <TowerVisual
              tiers={towerTiers}
              variant="vertical"
              gameMode="versus"
              topicId={topic.id}
              activeTeam={activeTeam}
              isUrgent={isUrgent}
              totalCompletedCount={completedTotal}
              ascendingLevel={ascendingLevel}
            />
          </div>

          {/* RIGHT LEDGER: Shared Sealed Answers Scroll with Explicit Team Tags */}
          <section
            aria-label="Respuestas selladas compartidas"
            className="rpg-panel-dark p-4 sm:p-5"
          >
            <div className="flex items-center justify-between border-b-2 border-[#394D70] pb-2.5">
              <h2 className="font-pixel-title text-xs tracking-wider text-[#F0C66A] px-text-shadow">
                SELLADAS
              </h2>
              <span className="font-pixel-hud text-xl leading-none text-[#77D8D5]">
                {usedAnswers.length} BLOQ.
              </span>
            </div>

            {usedAnswers.length === 0 ? (
              <p className="mt-4 font-pixel-body text-sm leading-relaxed text-[#C4D0E5]">
                Aún no hay respuestas selladas. Todo lo que acierte Rojo o Azul quedará bloqueado aquí para ambos equipos.
              </p>
            ) : (
              <ul
                data-testid="versus-used-answers-list"
                className="mt-3.5 max-h-[360px] space-y-2 overflow-y-auto pr-1"
              >
                {displayedUsedAnswers.map((item) => {
                  const itemRed = item.team === 'red';
                  return (
                    <li
                      key={`${item.level}-${item.canonicalId}`}
                      className="rpg-inset flex items-center justify-between gap-2 px-2.5 py-2 text-sm"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-pixel-hud text-lg leading-none text-[#F0C66A] shrink-0">
                          P{item.level}
                        </span>
                        <span
                          className={`font-pixel-hud text-base leading-none shrink-0 ${
                            itemRed ? 'text-[#F2ACA6]' : 'text-[#77D8D5]'
                          }`}
                        >
                          {itemRed ? 'ROJO' : 'AZUL'}
                        </span>
                        <span className="truncate font-pixel-body text-sm font-semibold text-[#F2E8D5]">
                          {item.canonicalName}
                        </span>
                      </div>
                      <PixelIcon name="lock" size={14} />
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </main>

      {/* Versus Pause Modal */}
      {isPaused && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="versus-pause-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsPaused(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#080B16]/82 px-4"
        >
          <div className="rpg-panel w-full max-w-sm p-6">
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
                className="rpg-btn rpg-btn-gold h-12 w-full font-pixel-title text-xs tracking-wider"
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
                data-testid="versus-forfeit-btn"
                onClick={handleForfeit}
                className="rpg-btn rpg-btn-red h-11 w-full font-pixel-body text-base font-bold"
              >
                <PixelIcon name="flag" size={16} />
                Rendirse ({getTeamName(activeTeam)})
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsPaused(false);
                  onRestartDuel();
                }}
                className="rpg-btn rpg-btn-slate h-11 w-full font-pixel-body text-base font-bold"
              >
                <PixelIcon name="restart" size={16} />
                Reiniciar duelo
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsPaused(false);
                  onExitToSetup();
                }}
                className="rpg-btn rpg-btn-slate h-11 w-full font-pixel-body text-base font-bold"
              >
                <PixelIcon name="arrowLeft" size={16} />
                Salir a equipos
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
