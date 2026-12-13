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
import {
  applySurvivalLifeLoss,
  buildSurvivalPodium,
  createSurvivalPlayers,
  getAvailableSurvivalTopics,
  getNextLivingPlayerIndex,
  getPoolTopicsByFilter,
  SURVIVAL_SEAT_META,
} from '../game/survivalEngine';
import type {
  GameSettings,
  SurvivalConfig,
  SurvivalMatchSummary,
  SurvivalPlayerState,
  SurvivalSeatSlot,
  SurvivalTowerRecord,
  SurvivalUsedAnswerRecord,
  TopicDefinition,
  TowerLevelStatus,
  TowerQuestion,
} from '../game/types';
import { PixelIcon } from '../pixel/PixelIcons';
import { PixelSceneBackdrop } from '../pixel/PixelSceneBackdrop';
import { TopicPixelIcon } from '../pixel/TopicPixelIcons';
import {
  fetchInfiniteNextQuestions,
  validatePlayerAnswer,
} from '../services/api';
import {
  buildReportFromEntries,
  sendLocalStatsReport,
  type LocalStatsReportEntry,
} from '../services/localStatsReporter';
import { LocalCountdownDisplay } from './CountdownDisplay';
import {
  SurvivalRouletteStage,
  type SurvivalCasualtyNotice,
} from './SurvivalRouletteStage';
import { TowerCinematicIntro } from './tower/TowerCinematicIntro';
import { TowerScene, type TowerSceneParticipant } from './tower/TowerScene';
import {
  TowerSealedAnswersWidget,
  type SealedAnswerItem,
} from './tower/TowerSealedAnswersWidget';

interface SurvivalPlayScreenProps {
  config: SurvivalConfig;
  settings: GameSettings;
  runKey: number;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onFinish: (summary: SurvivalMatchSummary) => void;
  onRestartMatch: () => void;
  onExitToSetup: () => void;
  onPauseStateChange: (paused: boolean) => void;
  onActiveTopicChange?: (topicId: string | null) => void;
}

type SurvivalPhase = 'roulette' | 'intro' | 'handoff' | 'active';

interface TowerFloorRecord {
  level: number;
  status: 'completed' | 'failed';
  answer?: string;
  playerSlot: SurvivalSeatSlot;
}

type FeedbackState =
  | { type: 'idle' }
  | { type: 'accepted'; message: string; points: number }
  | { type: 'invalid'; message: string }
  | { type: 'duplicate'; message: string }
  | { type: 'error'; message: string }
  | { type: 'timeout'; message: string };


export const SurvivalPlayScreen: React.FC<SurvivalPlayScreenProps> = ({
  config,
  settings,
  runKey,
  soundEnabled,
  onToggleSound,
  onFinish,
  onRestartMatch,
  onExitToSetup,
  onPauseStateChange,
  onActiveTopicChange,
}) => {
  const [players, setPlayers] = useState<SurvivalPlayerState[]>(() =>
    createSurvivalPlayers(config)
  );
  const [activePlayerIndex, setActivePlayerIndex] = useState(0);
  const [roundNumber, setRoundNumber] = useState(1);
  const [phase, setPhase] = useState<SurvivalPhase>('roulette');
  const [confirmSurrenderOpen, setConfirmSurrenderOpen] = useState(false);
  const [handoffReadyUnlocked, setHandoffReadyUnlocked] = useState(true);

  const [currentTopic, setCurrentTopic] = useState<TopicDefinition | null>(null);
  const [exhaustedTopicIds, setExhaustedTopicIds] = useState<string[]>([]);
  const [lastTopicId, setLastTopicId] = useState<string | undefined>(undefined);
  const [towerHistory, setTowerHistory] = useState<SurvivalTowerRecord[]>([]);
  const [casualtyNotice, setCasualtyNotice] =
    useState<SurvivalCasualtyNotice | null>(null);

  // Per-tower state (resets cleanly to Floor 1 / Fácil on every newly spun tower)
  const [questions, setQuestions] = useState<TowerQuestion[]>([]);
  const [isPrefetching, setIsPrefetching] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [usedAnswers, setUsedAnswers] = useState<SurvivalUsedAnswerRecord[]>([]);
  const [towerFloors, setTowerFloors] = useState<TowerFloorRecord[]>([]);
  const [timerResetKey, setTimerResetKey] = useState(0);
  const [isTimerUrgent, setIsTimerUrgent] = useState(false);
  const [inputValue, setInputValue] = useState('');
  const [isValidating, setIsValidating] = useState(false);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [isCardDismissedForAscent, setIsCardDismissedForAscent] = useState(false);
  const [ascendingLevel, setAscendingLevel] = useState<number | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [shakeTrigger, setShakeTrigger] = useState(0);
  const isFormShaking = useShakeAnimation(shakeTrigger);
  const isDesktopLg = useIsDesktopLg();
  const [feedback, setFeedback] = useState<FeedbackState>({ type: 'idle' });
  const [lastClearedRecap, setLastClearedRecap] = useState<{
    level: number;
    playerSlot: SurvivalSeatSlot;
    playerName: string;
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
  const statsReportEntriesRef = useRef<LocalStatsReportEntry[]>([]);
  const turnWrongAttemptsRef = useRef(0);
  const transitionTimeoutRef = useRef<number | null>(null);
  const climbStartTimeoutRef = useRef<number | null>(null);
  const handoffDebounceRef = useRef<number | null>(null);
  const prefetchInFlightRef = useRef(false);
  const towerSessionRef = useRef(0);
  const questionsRef = useRef<TowerQuestion[]>([]);
  const usedAnswersRef = useRef<SurvivalUsedAnswerRecord[]>([]);

  questionsRef.current = questions;
  usedAnswersRef.current = usedAnswers;

  const resetFloorTimer = useCallback(() => {
    turnWrongAttemptsRef.current = 0;
    remainingMsRef.current = QUESTION_TIME_LIMIT_SECONDS * 1000;
    setIsTimerUrgent(false);
    setTimerResetKey((k) => k + 1);
  }, []);

  const handleClosePause = useCallback(() => {
    setIsPaused(false);
  }, []);

  useDialogFocusTrap({
    isOpen: isPaused,
    containerRef: pauseDialogRef,
    onClose: handleClosePause,
  });

  // Sync pause state with parent
  useEffect(() => {
    onPauseStateChange(isPaused);
  }, [isPaused, onPauseStateChange]);

  // Report active tower topic for soundtrack transitions (menu theme during roulette)
  useEffect(() => {
    onActiveTopicChange?.(
      phase !== 'roulette' && currentTopic ? currentTopic.id : null
    );
  }, [phase, currentTopic, onActiveTopicChange]);

  useEffect(() => {
    return () => {
      onActiveTopicChange?.(null);
    };
  }, [onActiveTopicChange]);

  // Cleanup timeouts on unmount
  useEffect(() => {
    return () => {
      if (transitionTimeoutRef.current !== null) {
        window.clearTimeout(transitionTimeoutRef.current);
      }
      if (climbStartTimeoutRef.current !== null) {
        window.clearTimeout(climbStartTimeoutRef.current);
      }
      if (handoffDebounceRef.current !== null) {
        window.clearTimeout(handoffDebounceRef.current);
      }
    };
  }, []);

  // Reset full Survival match on runKey change
  useEffect(() => {
    towerSessionRef.current += 1;
    finishedRef.current = false;
    statsReportEntriesRef.current = [];
    turnWrongAttemptsRef.current = 0;
    prefetchInFlightRef.current = false;
    refocusAfterValidationRef.current = 'none';

    if (transitionTimeoutRef.current !== null) {
      window.clearTimeout(transitionTimeoutRef.current);
      transitionTimeoutRef.current = null;
    }
    if (climbStartTimeoutRef.current !== null) {
      window.clearTimeout(climbStartTimeoutRef.current);
      climbStartTimeoutRef.current = null;
    }
    if (handoffDebounceRef.current !== null) {
      window.clearTimeout(handoffDebounceRef.current);
      handoffDebounceRef.current = null;
    }

    setPlayers(createSurvivalPlayers(config));
    setActivePlayerIndex(0);
    setRoundNumber(1);
    setPhase('roulette');
    setHandoffReadyUnlocked(true);
    setCurrentTopic(null);
    setExhaustedTopicIds([]);
    setLastTopicId(undefined);
    setTowerHistory([]);
    setCasualtyNotice(null);

    setQuestions([]);
    setIsPrefetching(false);
    setCurrentIndex(0);
    setUsedAnswers([]);
    setTowerFloors([]);
    resetFloorTimer();
    setInputValue('');
    setIsValidating(false);
    setIsTransitioning(false);
    setIsCardDismissedForAscent(false);
    setAscendingLevel(null);
    setIsPaused(false);
    setFeedback({ type: 'idle' });
    setLastClearedRecap(null);
  }, [runKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const activePlayer = players[activePlayerIndex] ?? players[0];
  const activeSeat = SURVIVAL_SEAT_META[activePlayer.slot];

  const totalPoolSize = useMemo(
    () => getPoolTopicsByFilter(config.poolFilter).length,
    [config.poolFilter]
  );

  const roulettePoolInfo = useMemo(
    () =>
      getAvailableSurvivalTopics(
        config.poolFilter,
        exhaustedTopicIds,
        lastTopicId
      ),
    [config.poolFilter, exhaustedTopicIds, lastTopicId]
  );

  // Enter a newly spun tower starting cleanly at Floor 1 (Fácil)
  const handleTopicConfirmed = useCallback((topic: TopicDefinition) => {
    soundEngine.play('select');
    towerSessionRef.current += 1;
    prefetchInFlightRef.current = false;

    const recentIds = loadRecentQuestionIds(topic.id);
    const { seedQuestions } = buildInfiniteSeedQuestions(topic.id, recentIds);
    recordRecentQuestions(
      topic.id,
      seedQuestions.map((q) => q.prompt)
    );

    setCurrentTopic(topic);
    questionsRef.current = seedQuestions;
    setQuestions(seedQuestions);
    setCurrentIndex(0);
    setUsedAnswers([]);
    usedAnswersRef.current = [];
    setTowerFloors([]);
    resetFloorTimer();
    setInputValue('');
    setIsValidating(false);
    setIsTransitioning(false);
    setIsPrefetching(false);
    setAscendingLevel(null);
    setFeedback({ type: 'idle' });
    setLastClearedRecap(null);
    setCasualtyNotice(null);
    setPhase('intro');
    setHandoffReadyUnlocked(true);
  }, [resetFloorTimer]);

  // Local predictive Floor 7 after Floor 6 + background AI prefetch strictly for Floors 8+
  useEffect(() => {
    if (
      finishedRef.current ||
      prefetchInFlightRef.current ||
      phase === 'roulette' ||
      phase === 'intro' ||
      !currentTopic ||
      questions.length === 0
    ) {
      return;
    }

    if (questions.length < LOCAL_BANK_MAX_FLOOR) {
      if (currentIndex < 6) return;
      const floor7 = selectPredictiveFloor7Question({
        topicId: currentTopic.id,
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
      recordRecentQuestions(currentTopic.id, [floor7.prompt]);
      return;
    }

    // Do not call AI until Floor 6 is completed and players enter Floor 7
    if (currentIndex < 6) return;

    const targetBufferEnd = currentIndex + 4;
    if (questions.length >= targetBufferEnd) return;

    const sessionId = towerSessionRef.current;
    const startLevel = questions.length + 1;
    const askedPrompts = questions.map((q) => q.prompt);
    const alreadyTargetedIds = questions
      .filter((q) => q.level >= 7 && q.mostObviousCanonicalId)
      .map((q) => q.mostObviousCanonicalId);

    prefetchInFlightRef.current = true;
    setIsPrefetching(true);

    const batchCount = 2;

    fetchInfiniteNextQuestions({
      topicId: currentTopic.id,
      startLevel,
      count: batchCount,
      usedAnswers: usedAnswersRef.current,
      askedPrompts,
      alreadyTargetedIds,
      useAiGeneration: settings.useAiGeneration,
    })
      .then((res) => {
        if (towerSessionRef.current !== sessionId || finishedRef.current) return;

        let addedPrompts: string[] = [];
        setQuestions((prev) => {
          const merged = mergeUniqueUpcomingQuestions({
            existing: prev,
            incoming: res.questions,
            topicId: currentTopic.id,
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
          recordRecentQuestions(currentTopic.id, addedPrompts);
        }
      })
      .finally(() => {
        if (towerSessionRef.current === sessionId) {
          prefetchInFlightRef.current = false;
          setIsPrefetching(false);
        }
      });
  }, [
    phase,
    currentTopic,
    questions,
    currentIndex,
    usedAnswers.length,
    settings.useAiGeneration,
    isPrefetching,
  ]);

  const currentQuestion = questions[currentIndex] ?? null;
  const waitingForNextFloor =
    phase !== 'roulette' && phase !== 'intro' && !currentQuestion;

  // Focus input on active turn (desktop fine-pointer devices only) or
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

  // Focus ready button on handoff (desktop fine-pointer devices only)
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
    setPhase('active');
  }, [phase, handoffReadyUnlocked, isPaused, resetFloorTimer]);

  // Keyboard shortcuts: Escape pauses; Enter/Space starts turn from handoff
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

  const resolveLifeLoss = useCallback(
    (finishReason: 'timeout' | 'forfeit') => {
      if (!currentTopic || isTransitioning || finishedRef.current) return;

      setIsTransitioning(true);
      const loss = applySurvivalLifeLoss(players, activePlayerIndex);
      soundEngine.play(loss.wasEliminated ? 'eliminated' : 'lifeLost');

      const fallenSeat = SURVIVAL_SEAT_META[loss.fallenPlayer.slot];
      setFeedback({
        type: 'timeout',
        message: loss.wasEliminated
          ? `¡${loss.fallenPlayer.name} (${fallenSeat.code}) se quedó sin vidas y ha sido ELIMINADO!`
          : `¡Tiempo agotado! ${loss.fallenPlayer.name} (${fallenSeat.code}) pierde 1 vida (quedan ${loss.fallenPlayer.lives}).`,
      });

      const usedSet = new Set(usedAnswersRef.current.map((u) => u.canonicalId));
      const validPool = currentQuestion
        ? currentQuestion.knownAnswers
            .filter((k) => !usedSet.has(k.canonicalId))
            .map((k) => k.canonicalName)
        : [];
      const fallbackPool =
        validPool.length > 0
          ? validPool
          : currentQuestion?.obviousAnswers ?? [];
      const decisiveValidAnswers = Array.from(new Set(fallbackPool)).slice(
        0,
        4
      );

      if (finishReason === 'timeout' && currentQuestion && currentTopic) {
        statsReportEntriesRef.current.push({
          topicId: currentTopic.id,
          prompt: currentQuestion.prompt,
          floor: currentQuestion.level,
          resolution:
            turnWrongAttemptsRef.current > 0 ? 'failed' : 'no_response',
          attempts: turnWrongAttemptsRef.current,
        });
      }

      const decisiveFloor = currentQuestion?.level ?? currentIndex + 1;
      const floorsClearedInTower = towerFloors.filter(
        (f) => f.status === 'completed'
      ).length;

      setTowerFloors((prev) => [
        ...prev.filter((f) => f.level !== decisiveFloor),
        {
          level: decisiveFloor,
          status: 'failed',
          playerSlot: loss.fallenPlayer.slot,
        },
      ]);

      const towerRecord: SurvivalTowerRecord = {
        roundNumber,
        topicId: currentTopic.id,
        topicName: currentTopic.name,
        floorsCleared: floorsClearedInTower,
        fallenPlayerSlot: loss.fallenPlayer.slot,
        fallenPlayerName: loss.fallenPlayer.name,
        fallenPlayerEliminated: loss.wasEliminated,
        fallenPlayerRemainingLives: loss.fallenPlayer.lives,
        finishReason,
        decisiveFloor,
        decisivePrompt: currentQuestion?.prompt ?? '',
        decisiveValidAnswers,
      };

      const nextHistory = [...towerHistory, towerRecord];
      const nextExhausted = exhaustedTopicIds.includes(currentTopic.id)
        ? exhaustedTopicIds
        : [...exhaustedTopicIds, currentTopic.id];

      transitionTimeoutRef.current = window.setTimeout(() => {
        if (loss.winner) {
          finishedRef.current = true;
          soundEngine.play('victory');
          const podium = buildSurvivalPodium(loss.players);
          const totalFloorsCleared = loss.players.reduce(
            (sum, p) => sum + p.floorsCleared,
            0
          );
          const summary: SurvivalMatchSummary = {
            config,
            winner: loss.winner,
            podium,
            totalFloorsCleared,
            totalTowersPlayed: nextHistory.length,
            towerHistory: nextHistory,
            playedAt: new Date().toISOString(),
          };
          sendLocalStatsReport(
            buildReportFromEntries('survival', statsReportEntriesRef.current)
          );
          onFinish(summary);
          return;
        }

        // 2+ survivors remain -> Lock this tower forever, reset to Roulette for next living player!
        towerSessionRef.current += 1;
        prefetchInFlightRef.current = false;

        setPlayers(loss.players);
        setActivePlayerIndex(loss.nextActiveIndex);
        setTowerHistory(nextHistory);
        setExhaustedTopicIds(nextExhausted);
        setLastTopicId(currentTopic.id);
        setRoundNumber((r) => r + 1);
        setCasualtyNotice({
          fallenPlayer: loss.fallenPlayer,
          wasEliminated: loss.wasEliminated,
          previousTopicName: currentTopic.name,
          decisiveFloor,
          decisivePrompt: currentQuestion?.prompt ?? '',
          decisiveValidAnswers,
          finishReason,
        });

        setCurrentTopic(null);
        setQuestions([]);
        setCurrentIndex(0);
        setUsedAnswers([]);
        usedAnswersRef.current = [];
        setTowerFloors([]);
        setLastClearedRecap(null);
        setInputValue('');
        setFeedback({ type: 'idle' });
        setAscendingLevel(null);
        setIsCardDismissedForAscent(false);
        setIsTransitioning(false);
        setPhase('roulette');
      }, 1050);
    },
    [
      activePlayerIndex,
      config,
      currentIndex,
      currentQuestion,
      currentTopic,
      exhaustedTopicIds,
      isTransitioning,
      onFinish,
      players,
      roundNumber,
      towerFloors,
      towerHistory,
    ]
  );

  const handleTimeout = useCallback(() => {
    resolveLifeLoss('timeout');
  }, [resolveLifeLoss]);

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
      const matchedRecord =
        usedAnswers.find(
          (u) =>
            u.canonicalId &&
            verdict.canonicalId &&
            u.canonicalId === verdict.canonicalId
        ) ??
        (findUsedCollision(trimmed, usedAnswers) as
          | SurvivalUsedAnswerRecord
          | null);

      const dupMessage = matchedRecord
        ? `«${matchedRecord.canonicalName}» ya fue sellada por ${matchedRecord.playerName} (${SURVIVAL_SEAT_META[matchedRecord.playerSlot].code}) en el piso ${matchedRecord.level} de esta torre.`
        : verdict.reason;

      setFeedback({ type: 'duplicate', message: dupMessage });
      setShakeTrigger((n) => n + 1);
      return;
    }

    if (!verdict.isValid) {
      soundEngine.play('incorrect');
      turnWrongAttemptsRef.current += 1;
      refocusAfterValidationRef.current = 'select';
      setFeedback({ type: 'invalid', message: verdict.reason });
      setShakeTrigger((n) => n + 1);
      return;
    }

    refocusAfterValidationRef.current = 'none';

    // Valid answer! Seal for this tower, credit active player, rotate to next living player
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

    const newUsedRecord: SurvivalUsedAnswerRecord = {
      level: currentQuestion.level,
      playerSlot: activePlayer.slot,
      playerName: activePlayer.name,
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
    if (currentQuestion.level === 6 && currentTopic) {
      const firstSix = questionsRef.current.slice(0, 6);
      const floor7 = selectPredictiveFloor7Question({
        topicId: currentTopic.id,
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
      recordRecentQuestions(currentTopic.id, [floor7.prompt]);
    }

    const updatedPlayers = players.map((p, idx) =>
      idx === activePlayerIndex
        ? {
            ...p,
            floorsCleared: p.floorsCleared + 1,
            score: p.score + scoreBreakdown.totalPoints,
            fastestSeconds:
              p.fastestSeconds === null
                ? timeUsedSec
                : Math.min(p.fastestSeconds, timeUsedSec),
          }
        : p
    );
    setPlayers(updatedPlayers);

    if (currentTopic) {
      statsReportEntriesRef.current.push({
        topicId: currentTopic.id,
        prompt: currentQuestion.prompt,
        floor: currentQuestion.level,
        resolution: 'solved',
        attempts: turnWrongAttemptsRef.current + 1,
        canonicalId: verdict.canonicalId || undefined,
        solveTimeMs: Math.max(0, Math.round(timeUsedSec * 1000)),
      });
    }

    setTowerFloors((prev) => [
      ...prev.filter((f) => f.level !== currentQuestion.level),
      {
        level: currentQuestion.level,
        status: 'completed',
        answer: verdict.canonicalAnswer,
        playerSlot: activePlayer.slot,
      },
    ]);

    setIsTransitioning(true);
    setInputValue(verdict.canonicalAnswer);
    setFeedback({
      type: 'accepted',
      message: verdict.canonicalAnswer,
      points: scoreBreakdown.totalPoints,
    });
    soundEngine.play('correct');

    const clearedLevel = currentQuestion.level;
    const clearedSlot = activePlayer.slot;
    const clearedName = activePlayer.name;
    const nextIdx = getNextLivingPlayerIndex(updatedPlayers, activePlayerIndex);

    // Fase 1: Campo verde claro con respuesta canónica (950 ms) → Fase 2: ocultar tarjeta y escalar (1050 ms)
    climbStartTimeoutRef.current = window.setTimeout(() => {
      setIsCardDismissedForAscent(true);
      setAscendingLevel(clearedLevel);
      soundEngine.play('levelUp');

      transitionTimeoutRef.current = window.setTimeout(() => {
        setLastClearedRecap({
          level: clearedLevel,
          playerSlot: clearedSlot,
          playerName: clearedName,
          answer: verdict.canonicalAnswer,
          points: scoreBreakdown.totalPoints,
        });
        setCurrentIndex((prev) => prev + 1);
        setActivePlayerIndex(nextIdx);
        resetFloorTimer();
        setInputValue('');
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

  const handleForfeitTurn = () => {
    setIsPaused(false);
    resolveLifeLoss('forfeit');
  };

  const activeFloorNumber = currentIndex + 1;
  const activeTrapTier = getInfiniteTrapTier(activeFloorNumber);

  const sealedAnswerItems: SealedAnswerItem[] = useMemo(
    () =>
      usedAnswers.map((item) => {
        const seat = SURVIVAL_SEAT_META[item.playerSlot];
        return {
          key: `${item.level}-${item.canonicalId}`,
          canonicalName: item.canonicalName,
          floor: item.level,
          tagLabel: `${seat.code} · ${item.playerName}`,
          tagColorHex: seat.borderHex,
        };
      }),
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

  const countdownHeaderLeft = useMemo(
    () => (
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <PixelIcon name={activeSeat.iconName} size={18} />
          <span
            data-testid="survival-active-player-badge"
            className={`font-pixel-title text-xs sm:text-sm px-text-shadow truncate ${activeSeat.textAccentClass}`}
          >
            {activeSeat.code} · {activePlayer.name.toUpperCase()}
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
      activeSeat.iconName,
      activeSeat.textAccentClass,
      activeSeat.code,
      activePlayer.name,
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

  const survivalParticipants: TowerSceneParticipant[] = useMemo(
    () =>
      players.map((p, idx) => {
        const seat = SURVIVAL_SEAT_META[p.slot] ?? SURVIVAL_SEAT_META[0];
        const isActive = idx === activePlayerIndex;
        return {
          id: p.id,
          name: p.name,
          avatarId: p.avatarId || 'classic_climber',
          floor: isActive && ascendingLevel !== null ? ascendingLevel + 1 : activeFloorNumber,
          ascendingFromFloor: isActive ? ascendingLevel : null,
          ascentTriggerKey: isActive ? (ascendingLevel ?? 0) : 0,
          eliminated: p.eliminated,
          isLocal: isActive,
          accentHex: seat.borderHex,
        };
      }),
    [players, activePlayerIndex, ascendingLevel, activeFloorNumber]
  );

  if (phase === 'intro' && currentTopic) {
    return (
      <TowerCinematicIntro
        topicId={currentTopic.id}
        topic={currentTopic}
        mode="infinite"
        modeLabel={`Supervivencia · Ronda ${roundNumber}`}
        source="roulette"
        participants={survivalParticipants.map((p) => ({ ...p, floor: 1, ascendingFromFloor: null }))}
        starterNote={`Abre el piso 1: ${activePlayer.name}`}
        onComplete={() => setPhase('handoff')}
      />
    );
  }

  return (
    <div className="app-screen-shell relative w-full overflow-hidden bg-[#101426] text-[#F2E8D5] flex flex-col">
      {phase === 'roulette' || !currentTopic ? (
        <PixelSceneBackdrop variant="arena" dimLevel="deep" />
      ) : (
        /* Shared Full-Bleed Monumental TowerScene (siempre montada, independiente del teclado móvil) */
        <div className="absolute inset-0 z-0">
          <TowerScene
            topicId={currentTopic.id}
            mode="infinite"
            participants={survivalParticipants}
            focusFloor={ascendingLevel !== null ? ascendingLevel + 1 : activeFloorNumber}
            cameraMode="zoom"
            layout="stage"
            showBackdrop
            isUrgent={isUrgent}
            testId="survival-tower-scene"
          />
        </div>
      )}

      {/* Top Survival HUD Bar */}
      <header className="safe-top-bar relative z-10 border-b-4 border-[#080B16] bg-[#151B32]/95 px-3.5 py-2 sm:px-8 sm:py-2.5">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          <div className="min-w-0 flex items-center gap-2.5">
            {currentTopic ? (
              <div className="rpg-inset hidden sm:flex h-10 w-10 shrink-0 items-center justify-center">
                <TopicPixelIcon topicId={currentTopic.id} size={24} />
              </div>
            ) : (
              <PixelIcon name="roulette" size={20} />
            )}
            <span className="font-pixel-hud text-xl leading-none text-[#7FB5A4] whitespace-nowrap">
              RONDA {roundNumber}
            </span>
            <span aria-hidden="true" className="text-[#8993A8]">
              ·
            </span>
            <span className="font-pixel-body text-base sm:text-lg font-bold text-[#F2E8D5] truncate px-text-shadow">
              {currentTopic ? currentTopic.name : 'Ruleta de Supervivencia'}
            </span>
            {currentTopic && (
              <>
                <span aria-hidden="true" className="text-[#8993A8]">
                  ·
                </span>
                <span
                  data-testid="survival-hud-floor"
                  className="font-pixel-hud text-xl sm:text-2xl leading-none text-[#F0C66A] whitespace-nowrap"
                >
                  PISO {activeFloorNumber}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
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
              data-testid="survival-pause-btn"
              onClick={() => setIsPaused(true)}
              aria-label="Pausar partida"
              className="rpg-btn rpg-btn-slate h-11 w-11 p-0"
            >
              <PixelIcon name="pause" size={18} />
            </button>
          </div>
        </div>

        {/* Live 2-4 Players Lives Roster Strip */}
        <div
          data-testid="survival-roster-strip"
          className={`mx-auto mt-2 grid max-w-6xl gap-1.5 sm:gap-2 ${
            players.length === 2
              ? 'grid-cols-2'
              : players.length === 3
                ? 'grid-cols-2 sm:grid-cols-3'
                : 'grid-cols-2 lg:grid-cols-4'
          }`}
        >
          {players.map((p, idx) => {
            const seat = SURVIVAL_SEAT_META[p.slot];
            const isCurrent = idx === activePlayerIndex && !p.eliminated;

            return (
              <div
                key={p.id}
                data-testid={`survival-player-card-${p.slot}`}
                className={`flex items-center justify-between gap-1.5 sm:gap-2 border-2 px-2.5 py-1 sm:px-3 sm:py-1.5 ${
                  p.eliminated
                    ? 'border-[#394D70] bg-[#101426]/80 opacity-55'
                    : isCurrent
                      ? 'border-[#F0C66A] bg-[#202B49]'
                      : 'border-[#394D70] bg-[#101426]'
                }`}
              >
                <div className="min-w-0 flex items-center gap-2">
                  <PixelIcon
                    name={p.eliminated ? 'skull' : seat.iconName}
                    size={16}
                  />
                  <span
                    className={`font-pixel-hud text-lg leading-none shrink-0 ${
                      p.eliminated ? 'text-[#8993A8]' : seat.textAccentClass
                    }`}
                  >
                    {seat.code}
                  </span>
                  <span
                    className={`truncate font-pixel-body text-sm font-bold ${
                      p.eliminated
                        ? 'text-[#8993A8] line-through'
                        : 'text-[#F2E8D5]'
                    }`}
                  >
                    {p.name}
                  </span>
                </div>

                {p.eliminated ? (
                  <span className="font-pixel-hud text-sm leading-none text-[#D87872] uppercase shrink-0">
                    ELIMINADO
                  </span>
                ) : (
                  <div
                    className="flex items-center gap-0.5 shrink-0"
                    aria-label={`${p.lives} de ${p.maxLives} vidas`}
                  >
                    {Array.from({ length: p.maxLives }, (_, h) => (
                      <PixelIcon
                        key={h}
                        name={h < p.lives ? 'heart' : 'heartEmpty'}
                        size={14}
                      />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </header>

      {/* Main Arena Stage */}
      <main
        className={`keyboard-safe-main landscape-compact-main relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col ${
          phase === 'roulette'
            ? 'justify-start lg:justify-center'
            : 'justify-end pb-3 sm:pb-5'
        } px-3.5 py-3 sm:px-8 sm:py-5`}
        style={
          !isDesktopLg && isKeyboardOpen
            ? { paddingBottom: `${Math.max(12, keyboardInset + 8)}px` }
            : undefined
        }
      >
        {phase !== 'roulette' && (
          <p role="status" aria-live="polite" className="sr-only">
            {phase === 'handoff'
              ? `Pase de turno: ${activePlayer.name}, piso ${activeFloorNumber}.`
              : currentQuestion
                ? `Turno de ${activePlayer.name}, piso ${activeFloorNumber}, dificultad ${currentQuestion.difficulty}.`
                : ''}
          </p>
        )}

        {/* Mobile Respuestas Selladas Drawer (se colapsa automáticamente al abrir teclado) */}
        {!isDesktopLg && phase !== 'roulette' && (
          <div className="mb-2 flex justify-end">
            <TowerSealedAnswersWidget
              items={sealedAnswerItems}
              variant="mobile"
              isKeyboardOpen={isKeyboardOpen}
              emptyLabel="Aún no hay respuestas selladas en esta torre."
            />
          </div>
        )}

        {phase === 'roulette' ? (
          <SurvivalRouletteStage
            roundNumber={roundNumber}
            availableTopics={roulettePoolInfo.topics}
            totalPoolSize={totalPoolSize}
            poolRecycled={roulettePoolInfo.poolRecycled}
            nextPlayer={activePlayer}
            casualtyNotice={casualtyNotice}
            onTopicConfirmed={handleTopicConfirmed}
          />
        ) : (
          <div className="relative flex w-full flex-col items-center gap-3 lg:flex-row lg:items-end lg:justify-between lg:gap-6">
            {/* LEFT / BOTTOM STAGE: Handoff OR Active Turn (oculta al iniciar escalado) */}
            {phase === 'handoff' ? (
              <section
                data-testid="survival-handoff-panel"
                aria-label="Pase de turno"
                className={`flex w-full max-w-[660px] flex-col justify-between p-4 sm:p-6 bg-[#151B32]/92 backdrop-blur-[2px] ${activeSeat.panelClass}`}
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span
                      className={`inline-flex items-center gap-2 font-pixel-hud text-xl tracking-[0.14em] uppercase ${activeSeat.textAccentClass}`}
                    >
                      <PixelIcon name={activeSeat.iconName} size={18} />
                      PASE DE TURNO · {activeSeat.code} ({activeSeat.colorName})
                    </span>

                    <span className="rpg-inset px-3 py-1 font-pixel-hud text-xl leading-none text-[#F0C66A]">
                      PISO {activeFloorNumber} ·{' '}
                      {getInfiniteTierLabel(activeTrapTier).toUpperCase()}
                    </span>
                  </div>

                  {lastClearedRecap && (
                    <div className="rpg-inset mt-5 flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
                      <span className="font-pixel-body text-[#D8CCB6]">
                        Piso {lastClearedRecap.level} sellado por{' '}
                        <strong
                          className={
                            SURVIVAL_SEAT_META[lastClearedRecap.playerSlot]
                              .textAccentClass
                          }
                        >
                          {lastClearedRecap.playerName} (
                          {SURVIVAL_SEAT_META[lastClearedRecap.playerSlot].code}
                          )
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
                      className="rpg-inset mx-auto flex h-16 w-16 items-center justify-center"
                      style={{ borderColor: activeSeat.borderHex }}
                    >
                      <PixelIcon name={activeSeat.iconName} size={36} />
                    </div>

                    <p
                      className={`mt-4 font-pixel-hud text-2xl tracking-[0.14em] uppercase ${activeSeat.textAccentClass}`}
                    >
                      TURNO DE {activeSeat.code}
                    </p>

                    <h1
                      data-testid="survival-handoff-player-name"
                      className="mt-2 font-pixel-title text-xl sm:text-2xl lg:text-3xl leading-[1.35] text-[#FFFDF7] px-text-shadow-lg"
                    >
                      {activePlayer.name.toUpperCase()}
                    </h1>

                    <div
                      className="mt-3 flex items-center justify-center gap-1.5"
                      aria-label={`${activePlayer.lives} de ${activePlayer.maxLives} vidas restantes`}
                    >
                      {Array.from({ length: activePlayer.maxLives }, (_, h) => (
                        <PixelIcon
                          key={h}
                          name={h < activePlayer.lives ? 'heart' : 'heartEmpty'}
                          size={20}
                        />
                      ))}
                    </div>

                    <p className="mx-auto mt-3 max-w-md font-pixel-body text-sm sm:text-base text-[#D8CCB6]">
                      Pasa el dispositivo a{' '}
                      <strong className="text-[#FFFDF7]">
                        {activePlayer.name}
                      </strong>
                      . Torre:{' '}
                      <strong className="text-[#F0C66A]">
                        {currentTopic?.name}
                      </strong>{' '}
                      (Piso {activeFloorNumber}). El reloj de 30s está pausado hasta que confirmes.
                    </p>
                  </div>
                </div>

                <div className="flex flex-col items-center gap-3">
                  <button
                    ref={readyBtnRef}
                    type="button"
                    data-testid="survival-ready-btn"
                    disabled={!handoffReadyUnlocked}
                    onClick={handleStartTurn}
                    className="rpg-btn rpg-btn-gold min-h-[56px] w-full max-w-md px-6 py-2 font-pixel-title text-xs sm:text-sm tracking-wider disabled:opacity-60"
                  >
                    <PixelIcon name="play" size={18} tone="dark" />
                    LISTO, EMPEZAR TURNO
                  </button>
                  <span className="font-pixel-body text-xs text-[#AEBAD0]">
                    También puedes pulsar Enter o Espacio para revelar el piso {activeFloorNumber}.
                  </span>
                </div>
              </section>
            ) : !isCardDismissedForAscent ? (
              <section
                aria-label="Turno activo de Supervivencia"
                className={`flex w-full max-w-[660px] flex-col p-3.5 sm:p-5 lg:p-6 bg-[#151B32]/92 backdrop-blur-[2px] ${activeSeat.panelClass}`}
              >
                {/* Active Player Header + Isolated 30s Countdown */}
                <LocalCountdownDisplay
                  resetKey={timerResetKey}
                  isRunning={isTimerRunning}
                  isWaiting={waitingForNextFloor}
                  suppressUrgent={suppressUrgent}
                  remainingMsRef={remainingMsRef}
                  onTimeout={handleTimeout}
                  onUrgentChange={setIsTimerUrgent}
                  headerLeft={countdownHeaderLeft}
                  timerTextClass={activeSeat.textAccentClass}
                  barTheme="custom"
                  customBarBgClass={activeSeat.barBgClass}
                  urgentMessage="¡ÚLTIMOS SEGUNDOS — CUIDA TU VIDA!"
                />

                {waitingForNextFloor ? (
                  <div className="my-12 flex flex-col items-center justify-center text-center">
                    <PixelIcon
                      name="hourglass"
                      size={36}
                      className="animate-px-float"
                    />
                    <h2 className="mt-4 font-pixel-title text-sm sm:text-base leading-relaxed text-[#F0C66A] px-text-shadow">
                      FORJANDO EL PISO {activeFloorNumber}...
                    </h2>
                    <p className="mt-2 max-w-sm font-pixel-body text-sm sm:text-base text-[#D8CCB6]">
                      Preparando el siguiente desafío de {currentTopic?.name}. El reloj está pausado.
                    </p>
                  </div>
                ) : currentQuestion ? (
                  <>
                    <div className="rpg-inset landscape-compact-question mt-3 mb-3.5 sm:mt-5 sm:mb-5 min-h-[76px] sm:min-h-[112px] lg:min-h-[128px] flex items-center px-3.5 py-3 sm:px-5 sm:py-5">
                      <h1
                        data-testid="question-prompt"
                        className="font-pixel-body text-[18px] sm:text-[24px] lg:text-[26px] font-bold leading-[1.35] sm:leading-[1.42] text-[#FFFDF7]"
                      >
                        {currentQuestion.prompt}
                      </h1>
                    </div>

                    <form
                      ref={formRef}
                      onSubmit={handleSubmit}
                      className={`keyboard-scroll-target ${isFormShaking ? 'animate-shake' : ''}`.trim()}
                    >
                      <label htmlFor="survival-answer-input" className="sr-only">
                        Respuesta de {activePlayer.name} para el piso{' '}
                        {currentQuestion.level}
                      </label>
                      <div className="flex flex-col gap-2.5 sm:gap-3 sm:flex-row">
                        <input
                          ref={inputRef}
                          id="survival-answer-input"
                          data-testid="survival-answer-input"
                          type="text"
                          enterKeyHint="send"
                          autoComplete="off"
                          autoCorrect="off"
                          spellCheck={false}
                          disabled={isValidating || (isTransitioning && feedback.type !== 'accepted') || isPaused}
                          readOnly={feedback.type === 'accepted'}
                          data-correct={feedback.type === 'accepted' ? 'true' : undefined}
                          aria-invalid={isInputInvalid || undefined}
                          aria-describedby="survival-feedback-banner"
                          value={inputValue}
                          onFocus={ensureFormVisible}
                          onChange={(e) => {
                            if (feedback.type === 'accepted') return;
                            setInputValue(e.target.value);
                            if (
                              feedback.type === 'invalid' ||
                              feedback.type === 'duplicate' ||
                              feedback.type === 'error'
                            ) {
                              setFeedback({ type: 'idle' });
                            }
                          }}
                          placeholder={`Respuesta de ${activePlayer.name}...`}
                          className={`min-h-[50px] sm:min-h-[54px] flex-1 px-3.5 sm:px-4 py-2.5 sm:py-3 text-base sm:text-xl font-semibold transition-colors duration-200 disabled:opacity-60 ${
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
                          data-testid="survival-surrender-btn"
                          disabled={isValidating || isTransitioning || isPaused}
                          onClick={() => setConfirmSurrenderOpen(true)}
                          className="px-1 py-0.5 font-pixel-title text-[11px] uppercase tracking-wider text-[#F2ACA6] transition-colors hover:text-[#FF7A7A] disabled:opacity-40"
                        >
                          Rendirse
                        </button>
                      </div>
                    </form>

                    {/* Feedback Banner (en respuesta correcta solo se ilumina el input en verde claro) */}
                    {feedback.type !== 'accepted' && (
                      <div
                        id="survival-feedback-banner"
                        aria-live="polite"
                        className="mt-3 sm:mt-4 min-h-[40px] sm:min-h-[44px] flex items-center"
                      >
                        {feedback.type === 'invalid' && (
                          <div className="rpg-panel-coral flex w-full items-center gap-2.5 px-4 py-2.5 font-pixel-body text-sm sm:text-base font-medium text-[#F2ACA6]">
                            <PixelIcon name="cross" size={18} />
                            <span>{feedback.message}</span>
                          </div>
                        )}

                        {feedback.type === 'duplicate' && (
                          <div
                            data-testid="survival-duplicate-banner"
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
                            <PixelIcon name="heartEmpty" size={18} />
                            <span>{feedback.message}</span>
                          </div>
                        )}

                        {feedback.type === 'idle' && (
                          <p className="font-pixel-body text-sm text-[#AEBAD0]">
                            Responde antes de los 30s para pasar el turno. Si se agota el tiempo pierdes 1 vida y la ruleta sortea una nueva torre.
                          </p>
                        )}
                      </div>
                    )}
                  </>
                ) : null}
              </section>
            ) : (
              <div className="w-full max-w-[660px]" aria-hidden="true" />
            )}

            {/* DESKTOP SHARED SEALED LEDGER FOR CURRENT TOWER */}
            {isDesktopLg && (
              <div className="w-[270px] shrink-0">
                <TowerSealedAnswersWidget
                  items={sealedAnswerItems}
                  variant="desktop"
                  emptyLabel="Aún no hay respuestas selladas en esta torre."
                />
              </div>
            )}
          </div>
        )}
      </main>

      {/* Pause Modal */}
      {isPaused && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsPaused(false);
          }}
          className="modal-viewport-overlay fixed inset-x-0 z-50 flex items-start sm:items-center justify-center bg-[#080B16]/80 p-4 overflow-y-auto"
        >
          <div
            ref={pauseDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="survival-pause-title"
            tabIndex={-1}
            className="rpg-panel my-auto w-full max-w-md p-5 sm:p-6"
          >
            <h2
              id="survival-pause-title"
              className="font-pixel-title text-base sm:text-lg text-[#F0C66A] px-text-shadow"
            >
              SUPERVIVENCIA EN PAUSA
            </h2>
            <p className="mt-2 font-pixel-body text-sm text-[#D8CCB6]">
              El reloj está detenido. Ronda {roundNumber}
              {currentTopic ? ` · ${currentTopic.name}` : ' · Ruleta'}.
            </p>

            <div className="mt-5 flex flex-col gap-3">
              <button
                type="button"
                onClick={() => setIsPaused(false)}
                className="rpg-btn rpg-btn-gold min-h-[48px] py-2 font-pixel-title text-xs tracking-wider"
              >
                <PixelIcon name="play" size={16} tone="dark" />
                CONTINUAR
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsPaused(false);
                  onRestartMatch();
                }}
                className="rpg-btn rpg-btn-slate min-h-[44px] py-2 font-pixel-body text-sm font-bold"
              >
                <PixelIcon name="restart" size={16} />
                Reiniciar supervivencia
              </button>

              <div className="mt-1 border-t-2 border-[#394D70] pt-3 flex flex-col gap-2.5">
                {phase !== 'roulette' && currentTopic && (
                  <button
                    type="button"
                    data-testid="survival-forfeit-btn"
                    onClick={handleForfeitTurn}
                    className="rpg-btn rpg-btn-red min-h-[44px] py-2 font-pixel-body text-sm font-bold"
                  >
                    <PixelIcon name="heartEmpty" size={16} />
                    Ceder turno de {activePlayer.name} (-1 vida)
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setIsPaused(false);
                    onExitToSetup();
                  }}
                  className="rpg-btn rpg-btn-slate min-h-[44px] py-2 font-pixel-body text-sm font-bold"
                >
                  <PixelIcon name="arrowLeft" size={16} />
                  Cambiar jugadores y vidas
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
          data-testid="survival-surrender-confirm-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#080B16]/80 px-4"
        >
          <div className="rpg-panel max-w-md border-[#E15759] bg-[#151B32] p-5 text-center">
            <h2 className="font-pixel-title text-sm text-[#F2ACA6]">
              ¿SEGURO QUE QUIERES RENDIRTE?
            </h2>
            <p className="mt-2.5 font-pixel-body text-sm text-[#D8CCB6]">
              {activePlayer.name} cederá este turno y perderá una vida.
            </p>
            <div className="mt-4 flex justify-center gap-3">
              <button
                type="button"
                data-testid="survival-surrender-cancel-btn"
                onClick={() => setConfirmSurrenderOpen(false)}
                className="rpg-btn rpg-btn-slate px-4 py-2 font-pixel-title text-xs"
              >
                CANCELAR
              </button>
              <button
                type="button"
                data-testid="survival-surrender-confirm-btn"
                onClick={() => {
                  setConfirmSurrenderOpen(false);
                  handleForfeitTurn();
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
