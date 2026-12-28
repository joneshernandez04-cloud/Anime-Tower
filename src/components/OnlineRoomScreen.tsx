import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_AVATAR_ID } from '../game/avatarCatalog';
import { ALL_TOPICS, getTopicById } from '../game/catalog';
import type {
  CapitanOtakuRoundsOption,
  CapitanOtakuTargetScoreOption,
  CapitanOtakuTurnSecondsOption,
  CapitanOtakuWinMode,
  OnlineRoomChatMessage,
  OnlineRoomMode,
  OnlineRoomState,
  RoomVisibility,
  TowerRushTowerFloors,
} from '../game/roomTypes';
import {
  getDifficultyForLevel,
  getInfiniteTierLabel,
} from '../game/scoring';
import { soundEngine } from '../game/sound';
import { SURVIVAL_SEAT_META } from '../game/survivalEngine';
import { AVAILABLE_TOWERS } from '../game/towerSceneRegistry';
import type { RoulettePoolFilter, SurvivalSeatSlot } from '../game/types';
import { useIsDesktopLg } from '../hooks/useIsDesktopLg';
import {
  focusAnswerInputIfDesktop,
  useMobileKeyboardViewport,
} from '../hooks/useMobileKeyboardViewport';
import { useShakeAnimation } from '../hooks/useShakeAnimation';
import { useTwoStepConfirm } from '../hooks/useTwoStepConfirm';
import { PixelIcon } from '../pixel/PixelIcons';
import { PixelSceneBackdrop } from '../pixel/PixelSceneBackdrop';
import { TopicPixelIcon } from '../pixel/TopicPixelIcons';
import { probeBackendHealth } from '../services/networkHealth';
import {
  fetchRoomPreview,
  OnlineRoomClient,
  type RoomPreviewResult,
  type RoomSessionCredentials,
} from '../services/roomClient';
import { OnlineCountdownDisplay } from './CountdownDisplay';
import { OnlineChatHeaderButton, OnlineRoomChat } from './OnlineRoomChat';
import { AvatarPortrait, AvatarSprite } from './AvatarSprite';
import { OwnedAvatarQuickPicker } from './OwnedAvatarQuickPicker';
import { TopicIntroCover } from './TopicIntroCover';
import { TowerCinematicIntro } from './tower/TowerCinematicIntro';
import { TowerScene } from './tower/TowerScene';
import { TowerVisual, type TowerTierInfo } from './TowerVisual';
import {
  VersusArenaView,
  type VersusPrivateFeedback,
} from './versus-online/VersusArenaView';
import { VersusIntroStage } from './versus-online/VersusIntroStage';
import { VersusPodiumView } from './versus-online/VersusPodiumView';
import {
  TowerRushArenaView,
  type TowerRushPrivateFeedback,
} from './tower-rush/TowerRushArenaView';
import { useModeTutorial } from '../hooks/useModeTutorial';
import { ModeTutorialOverlay } from './ModeTutorialOverlay';
import {
  TournamentBracketPanel,
  type TournamentMatchAssignment,
} from './TournamentBracketPanel';
import type { PublicTournamentStateDTO } from '../server/tournamentRepository';
import { TowerRushPodiumView } from './tower-rush/TowerRushPodiumView';
import {
  CapitanOtakuArenaView,
  type CapitanOtakuFeedback,
} from './capitan-otaku/CapitanOtakuArenaView';
import { CapitanOtakuPodiumView } from './capitan-otaku/CapitanOtakuPodiumView';
import {
  PixelCaptainHatSvg,
  PixelHorizonLayer,
  PixelOceanBackLayer,
  PixelOceanWavesLayer,
  PixelShipSprite,
  PixelSkyLayer,
} from './capitan-otaku/CapitanOtakuPixelScene';

interface OnlineRoomScreenProps {
  initialMode?: OnlineRoomMode;
  initialRoomCode?: string;
  initialVisibility?: RoomVisibility;
  initialSessionSeed?: {
    code: string;
    playerId: string;
    playerToken: string;
    state: OnlineRoomState;
  } | null;
  accountUsername?: string | null;
  accountPlayerId?: string | null;
  activeAvatarId?: string;
  unlockedAvatarIds?: readonly string[];
  onSelectAvatar?: (avatarId: string) => void;
  onOpenAvatars?: () => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onOpenSettings: () => void;
  onExit: () => void;
  onActiveTopicChange?: (topicId: string | null) => void;
  onBodyStateChange?: (state: 'title' | 'playing' | 'gameover') => void;
}


function buildInviteLink(code: string): string {
  if (typeof window === 'undefined') return `/?room=${code}`;
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('room', code);
  return url.toString();
}

function syncRoomUrlParam(code: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (code) {
      url.searchParams.set('room', code);
    } else {
      url.searchParams.delete('room');
    }
    window.history.replaceState(null, '', url.pathname + url.search);
  } catch {
    // Ignore history API restrictions in sandboxed iframes
  }
}

async function copyTextSafely(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export const OnlineRoomScreen: React.FC<OnlineRoomScreenProps> = ({
  initialMode = 'versus',
  initialRoomCode = '',
  initialVisibility = 'private',
  initialSessionSeed = null,
  accountUsername = null,
  accountPlayerId = null,
  activeAvatarId,
  unlockedAvatarIds,
  onSelectAvatar,
  onOpenAvatars,
  soundEnabled,
  onToggleSound,
  onOpenSettings,
  onExit,
  onActiveTopicChange,
  onBodyStateChange,
}) => {
  const normalizedInitialCode = initialRoomCode
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);

  const [createMode, setCreateMode] = useState<OnlineRoomMode>(initialMode);
  const [captainFeedback, setCaptainFeedback] = useState<CapitanOtakuFeedback | null>(null);
  const [createTowerFloors, setCreateTowerFloors] = useState<TowerRushTowerFloors>(7);
  const [createCaptainWinMode, setCreateCaptainWinMode] = useState<CapitanOtakuWinMode>('rounds');
  const [createCaptainRounds, setCreateCaptainRounds] = useState<CapitanOtakuRoundsOption>(7);
  const [createCaptainTargetScore, setCreateCaptainTargetScore] = useState<CapitanOtakuTargetScoreOption>(20);
  const [createCaptainTurnSeconds, setCreateCaptainTurnSeconds] = useState<CapitanOtakuTurnSecondsOption>(15);
  const [hostNameInput, setHostNameInput] = useState('');
  const [joinCodeInput, setJoinCodeInput] = useState(normalizedInitialCode);
  const [joinNameInput, setJoinNameInput] = useState('');
  const [roomPreview, setRoomPreview] = useState<RoomPreviewResult | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);

  const [credentials, setCredentials] = useState<RoomSessionCredentials | null>(() =>
    initialSessionSeed
      ? {
          code: initialSessionSeed.code,
          playerId: initialSessionSeed.playerId,
          playerToken: initialSessionSeed.playerToken,
        }
      : null
  );
  const [roomState, setRoomState] = useState<OnlineRoomState | null>(
    () => initialSessionSeed?.state ?? null
  );
  const [chatMessages, setChatMessages] = useState<OnlineRoomChatMessage[]>([]);
  const [inGameChatOpen, setInGameChatOpen] = useState(false);
  const [inGameChatUnread, setInGameChatUnread] = useState(0);
  const inGameChatOpenRef = useRef(false);
  inGameChatOpenRef.current = inGameChatOpen;
  const localPlayerIdRef = useRef<string | null>(initialSessionSeed?.playerId ?? null);
  localPlayerIdRef.current = credentials?.playerId ?? null;
  const currentPhaseRef = useRef<OnlineRoomState['phase'] | null>(
    initialSessionSeed?.state.phase ?? null
  );
  currentPhaseRef.current = roomState?.phase ?? null;
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isServerWaking, setIsServerWaking] = useState(false);
  const [isReconnecting, setIsReconnecting] = useState(false);
  const [copiedTarget, setCopiedTarget] = useState<'link' | 'code' | null>(null);
  const [versusPrivateFeedback, setVersusPrivateFeedback] =
    useState<VersusPrivateFeedback | null>(null);
  const [towerRushPrivateFeedback, setTowerRushPrivateFeedback] =
    useState<TowerRushPrivateFeedback | null>(null);

  const [answerInput, setAnswerInput] = useState('');
  const [isTimerUrgent, setIsTimerUrgent] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);
  const isFormShaking = useShakeAnimation(shakeKey);
  const isDesktopLg = useIsDesktopLg();
  const [confirmSurvivalSurrenderOpen, setConfirmSurvivalSurrenderOpen] =
    useState(false);
  const [rouletteDisplayIdx, setRouletteDisplayIdx] = useState(0);
  const [tournamentState, setTournamentState] =
    useState<PublicTournamentStateDTO | null>(null);
  const [tournamentAssignment, setTournamentAssignment] =
    useState<TournamentMatchAssignment | null>(null);
  const [tournamentCodeInput, setTournamentCodeInput] = useState('');
  const [tournamentCapacity, setTournamentCapacity] = useState<4 | 8 | 16>(8);
  const [tournamentError, setTournamentError] = useState<string | null>(null);
  const onlineTutorial = useModeTutorial('versus');

  const clientRef = useRef<OnlineRoomClient | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);
  const { ensureFormVisible } = useMobileKeyboardViewport(formRef);
  const refocusAfterValidationRef = useRef<'none' | 'focus' | 'select'>('none');
  const lastFeedbackIdRef = useRef<number>(0);
  const lastPhaseRef = useRef<string>('');
  const lastActiveFloorRef = useRef<number>(0);
  const currentVersusRoundIdRef = useRef<number>(0);
  const copiedTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copiedTimeoutRef.current !== null) {
        window.clearTimeout(copiedTimeoutRef.current);
      }
    };
  }, []);

  // Silent background warm-up ping so Render Free Tier begins waking up immediately
  useEffect(() => {
    void probeBackendHealth();
  }, []);

  // Report active online topic for soundtrack transitions (menu theme in hub/lobby/roulette/results)
  useEffect(() => {
    const activeTopic =
      roomState?.phase === 'playing' && roomState.currentTopicId
        ? roomState.currentTopicId
        : null;
    onActiveTopicChange?.(activeTopic);
  }, [roomState?.phase, roomState?.currentTopicId, onActiveTopicChange]);

  useEffect(() => {
    return () => {
      onActiveTopicChange?.(null);
    };
  }, [onActiveTopicChange]);

  // Reset scroll to top on online room phase transitions (UX-01)
  useEffect(() => {
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    }
  }, [roomState?.phase]);

  // Mirror online room phase to document.body.dataset.state via App (UX-11)
  useEffect(() => {
    const phase = roomState?.phase;
    if (phase === 'playing' || phase === 'roulette' || phase === 'intro') {
      onBodyStateChange?.('playing');
    } else if (phase === 'finished') {
      onBodyStateChange?.('gameover');
    } else {
      onBodyStateChange?.('title');
    }
  }, [roomState?.phase, onBodyStateChange]);

  useEffect(() => {
    return () => {
      onBodyStateChange?.('title');
    };
  }, [onBodyStateChange]);

  // Initialize WebSocket client once per screen mount
  useEffect(() => {
    const client = new OnlineRoomClient({
      onJoined: (creds, state, offset) => {
        currentVersusRoundIdRef.current = state.versus?.roundId ?? 0;
        setCredentials(creds);
        setRoomState(state);
        setClockOffsetMs(offset);
        setVersusPrivateFeedback(null);
        setTowerRushPrivateFeedback(null);
        setErrorBanner(null);
        setIsConnecting(false);
        setIsServerWaking(false);
        setIsReconnecting(false);
        syncRoomUrlParam(creds.code);
        soundEngine.play('select');
      },
      onState: (state, offset) => {
        currentVersusRoundIdRef.current = state.versus?.roundId ?? 0;
        setRoomState(state);
        setClockOffsetMs(offset);
        setErrorBanner(null);
        setIsConnecting(false);
        setIsServerWaking(false);
      },
      onVersusAnswerFeedback: (feedback) => {
        if (
          currentVersusRoundIdRef.current > 0 &&
          feedback.roundId !== currentVersusRoundIdRef.current
        ) {
          return;
        }
        setVersusPrivateFeedback(feedback);
        if (feedback.status === 'accepted') {
          soundEngine.play('correct');
        } else if (feedback.status === 'duplicate') {
          soundEngine.play('duplicate');
        } else {
          soundEngine.play('incorrect');
        }
      },
      onTowerRushAnswerFeedback: (feedback) => {
        setTowerRushPrivateFeedback(feedback);
        if (feedback.status === 'accepted') {
          soundEngine.play('correct');
        } else if (feedback.status === 'duplicate_self') {
          soundEngine.play('duplicate');
        } else {
          soundEngine.play('incorrect');
        }
      },
      onCaptainActionAccepted: (ack) => {
        soundEngine.play('correct');
        setCaptainFeedback({
          id: Date.now(),
          kind: 'accepted',
          message: ack.roundClosed ? 'Acción registrada. Cerrando ronda...' : 'Acción registrada.',
        });
      },
      onCaptainActionRejected: (err) => {
        soundEngine.play('incorrect');
        setCaptainFeedback({
          id: Date.now(),
          kind: 'rejected',
          message: err.message,
        });
      },
      onError: (message, code) => {
        if (
          code === 'NOT_FOUND' ||
          code === 'UNAUTHORIZED' ||
          code === 'ROOM_INTERRUPTED' ||
          code === 'ROOM_EXPIRED'
        ) {
          currentVersusRoundIdRef.current = 0;
          setCredentials(null);
          setRoomState(null);
          setChatMessages([]);
          setInGameChatOpen(false);
          setInGameChatUnread(0);
          setVersusPrivateFeedback(null);
          setTowerRushPrivateFeedback(null);
          setIsReconnecting(false);
          syncRoomUrlParam(null);
        }
        setErrorBanner(message);
        setIsConnecting(false);
        setIsServerWaking(false);
        soundEngine.play('incorrect');
      },
      onKicked: (reason) => {
        currentVersusRoundIdRef.current = 0;
        setCredentials(null);
        setRoomState(null);
        setChatMessages([]);
        setInGameChatOpen(false);
        setInGameChatUnread(0);
        setVersusPrivateFeedback(null);
        setTowerRushPrivateFeedback(null);
        setErrorBanner(reason);
        syncRoomUrlParam(null);
        soundEngine.play('timeout');
      },
      onChatHistory: (history) => {
        setChatMessages(history.slice(-50));
      },
      onChatMessage: (message) => {
        let isNew = false;
        setChatMessages((prev) => {
          if (prev.some((m) => m.id === message.id)) return prev;
          isNew = true;
          const next = [...prev, message];
          return next.length > 50 ? next.slice(next.length - 50) : next;
        });
        if (
          isNew &&
          currentPhaseRef.current &&
          currentPhaseRef.current !== 'lobby' &&
          !inGameChatOpenRef.current &&
          message.playerId !== localPlayerIdRef.current
        ) {
          setInGameChatUnread((count) => Math.min(99, count + 1));
        }
      },
      onReconnectingChange: (reconnecting) => {
        setIsReconnecting(reconnecting);
      },
      onWakeupStateChange: (state) => {
        setIsServerWaking(state === 'waking');
      },
      onTournamentState: (state) => {
        setTournamentState(state as PublicTournamentStateDTO);
        setTournamentError(null);
      },
      onTournamentMatchAssigned: (assigned) => {
        setTournamentAssignment({
          tournamentId: assigned.tournamentId,
          matchId: assigned.matchId,
          roundNumber: assigned.roundNumber,
          roomCode: assigned.roomCode,
        });
      },
      onTournamentRoundAdvanced: () => {
        setTournamentAssignment(null);
      },
      onTournamentError: (message) => {
        setTournamentError(message);
      },
    });
    clientRef.current = client;
    if (initialSessionSeed) {
      const creds = {
        code: initialSessionSeed.code,
        playerId: initialSessionSeed.playerId,
        playerToken: initialSessionSeed.playerToken,
      };
      syncRoomUrlParam(initialSessionSeed.code);
      client.adoptSession(creds);
    }

    return () => {
      client.disconnect();
      clientRef.current = null;
    };
  }, []);

  // Clear private Versus feedback whenever a new round or non-round phase begins
  useEffect(() => {
    setVersusPrivateFeedback(null);
  }, [roomState?.versus?.roundId, roomState?.versus?.matchPhase]);

  useEffect(() => {
    setTowerRushPrivateFeedback(null);
  }, [roomState?.towerRush?.matchPhase, roomState?.phase]);

  // Fetch room preview whenever a 6-char code is typed or provided via invite link.
  // Automatically retries if Render Free Tier is waking up from idle sleep.
  useEffect(() => {
    if (roomState) return;
    if (joinCodeInput.length !== 6) {
      setRoomPreview(null);
      return;
    }
    let cancelled = false;
    let retryTimer: number | null = null;
    let attempts = 0;

    const loadPreview = async () => {
      if (cancelled) return;
      if (attempts === 0) {
        setLoadingPreview(true);
      }
      const preview = await fetchRoomPreview(joinCodeInput);
      if (cancelled) return;
      setRoomPreview(preview);
      setLoadingPreview(false);

      if (preview.serverWaking && attempts < 12) {
        attempts += 1;
        retryTimer = window.setTimeout(() => {
          void loadPreview();
        }, 4000);
      }
    };

    void loadPreview();

    return () => {
      cancelled = true;
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
      }
    };
  }, [joinCodeInput, roomState]);


  // Synchronized roulette reel animation during phase === 'roulette'
  useEffect(() => {
    if (!roomState || roomState.phase !== 'roulette' || !roomState.roulette) {
      return;
    }
    const candidates = roomState.roulette.candidateTopicIds;
    if (candidates.length === 0) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let step = 0;
    let timerId: number | null = null;
    const totalMs = Math.max(
      800,
      roomState.roulette.revealEndsAt - (Date.now() + clockOffsetMs)
    );
    const startAt = Date.now();

    const tick = () => {
      const elapsed = Date.now() - startAt;
      const remaining = totalMs - elapsed;
      if (remaining <= 650) {
        setRouletteDisplayIdx(candidates.length - 1);
        soundEngine.play('rouletteWin');
        return;
      }
      step += 1;
      setRouletteDisplayIdx(step % Math.max(1, candidates.length - 1));
      soundEngine.play('rouletteTick');
      const progress = Math.min(1, elapsed / totalMs);
      const nextDelay = prefersReducedMotion
        ? Math.round(280 + progress * 220)
        : Math.round(75 + Math.pow(progress, 2.2) * 290);
      timerId = window.setTimeout(tick, nextDelay);
    };

    setRouletteDisplayIdx(0);
    timerId = window.setTimeout(tick, prefersReducedMotion ? 260 : 90);
    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [roomState?.phase, roomState?.roulette?.revealEndsAt, clockOffsetMs]);

  // Sound effects & input focus reactions to authoritative server events
  useEffect(() => {
    if (!roomState) return;

    // Feedback SFX + shake on invalid/duplicate
    if (roomState.feedback && roomState.feedback.id !== lastFeedbackIdRef.current) {
      lastFeedbackIdRef.current = roomState.feedback.id;
      const t = roomState.feedback.type;
      if (t === 'accepted') {
        soundEngine.play('correct');
        refocusAfterValidationRef.current = 'none';
        setAnswerInput('');
      } else if (t === 'invalid' || t === 'duplicate') {
        soundEngine.play(t === 'duplicate' ? 'duplicate' : 'incorrect');
        if (credentials && roomState.activePlayerId === credentials.playerId) {
          refocusAfterValidationRef.current = 'select';
        }
        setShakeKey((k) => k + 1);
      } else if (t === 'error') {
        if (credentials && roomState.activePlayerId === credentials.playerId) {
          refocusAfterValidationRef.current = 'focus';
        }
      } else if (t === 'timeout' || t === 'forfeit' || t === 'life-lost') {
        refocusAfterValidationRef.current = 'none';
        soundEngine.play('timeout');
      }
    }

    // Victory fanfare when entering finished phase (skip automatic victory SFX in Versus Online ties/losses)
    const isVersusOnline = roomState.mode === 'versus' && Boolean(roomState.versus);
    const isTowerRush = roomState.mode === 'tower-rush' && Boolean(roomState.towerRush);
    if (roomState.phase === 'finished' && lastPhaseRef.current !== 'finished') {
      if (isVersusOnline && roomState.versus) {
        const localWon =
          roomState.versus.hasWinner &&
          !roomState.versus.isTie &&
          credentials !== null &&
          roomState.versus.winnerPlayerIds.includes(credentials.playerId);
        if (localWon) {
          soundEngine.play('victory');
        }
      } else if (isTowerRush && roomState.towerRush) {
        const localWon =
          roomState.towerRush.hasWinner &&
          credentials !== null &&
          roomState.towerRush.winnerPlayerId === credentials.playerId;
        if (localWon) {
          soundEngine.play('victory');
        }
      } else {
        soundEngine.play('victory');
      }
    }
    lastPhaseRef.current = roomState.phase;

    // Reset floor tracker & focus input when floor or phase changes (legacy/survival flow)
    if (roomState.phase !== 'playing') {
      lastActiveFloorRef.current = 0;
      setIsTimerUrgent(false);
    } else if (
      !isVersusOnline &&
      !isTowerRush &&
      roomState.activeFloorNumber !== lastActiveFloorRef.current
    ) {
      lastActiveFloorRef.current = roomState.activeFloorNumber;
      if (roomState.activeFloorNumber > 1) {
        soundEngine.play('levelUp');
      }
      setAnswerInput('');
    }
  }, [roomState, credentials]);

  const myPlayer = useMemo(() => {
    if (!roomState || !credentials) return null;
    return roomState.players.find((p) => p.id === credentials.playerId) ?? null;
  }, [roomState, credentials]);

  const isHost = Boolean(
    roomState && credentials && roomState.hostPlayerId === credentials.playerId
  );
  const activePlayer = useMemo(() => {
    if (!roomState?.activePlayerId) return null;
    return roomState.players.find((p) => p.id === roomState.activePlayerId) ?? null;
  }, [roomState]);

  const isMyTurn = Boolean(
    roomState &&
      roomState.phase === 'playing' &&
      credentials &&
      roomState.activePlayerId === credentials.playerId
  );

  // Auto-focus answer input whenever it becomes my turn (desktop fine-pointer only),
  // or restore focus after a rejected submission once disabled clears in DOM
  useEffect(() => {
    if (isMyTurn && roomState && !roomState.isValidating && !roomState.ascendingLevel) {
      const pendingRefocus = refocusAfterValidationRef.current;
      if (pendingRefocus !== 'none') {
        refocusAfterValidationRef.current = 'none';
        const id = window.setTimeout(() => {
          if (pendingRefocus === 'select') {
            inputRef.current?.select();
          }
          inputRef.current?.focus();
        }, 20);
        return () => window.clearTimeout(id);
      }
      const id = window.setTimeout(() => {
        focusAnswerInputIfDesktop(inputRef.current);
      }, 60);
      return () => window.clearTimeout(id);
    }
    if (!isMyTurn) {
      refocusAfterValidationRef.current = 'none';
    }
  }, [
    isMyTurn,
    roomState?.activeFloorNumber,
    roomState?.isValidating,
    roomState?.ascendingLevel,
    roomState?.feedback?.id,
  ]);

  // Reset pending surrender confirmation whenever turn/floor/validation state changes
  useEffect(() => {
    setConfirmSurvivalSurrenderOpen(false);
  }, [
    isMyTurn,
    roomState?.phase,
    roomState?.activeFloorNumber,
    roomState?.isValidating,
    roomState?.ascendingLevel,
  ]);

  const isUrgent = Boolean(
    roomState &&
      roomState.phase === 'playing' &&
      roomState.turnEndsAt !== null &&
      !roomState.isValidating &&
      roomState.ascendingLevel === null &&
      isTimerUrgent
  );

  const displayedUsedAnswers = useMemo(
    () => (roomState ? [...roomState.usedAnswers].reverse() : []),
    [roomState?.usedAnswers]
  );

  const handleCreateRoom = (e: React.FormEvent) => {
    e.preventDefault();
    if (isConnecting) return;
    setErrorBanner(null);
    onlineTutorial.triggerIfUnseen(
      createMode === 'capitan-otaku' ? 'versus' : createMode,
      () => {
      setIsConnecting(true);
      clientRef.current?.createRoom({
        mode: createMode,
        ...(initialVisibility === 'public' ? { visibility: 'public' } : {}),
        playerName: accountUsername || hostNameInput.trim() || 'Jugador 1',
        ...(createMode === 'tower-rush' ? { towerFloors: createTowerFloors } : {}),
        ...(createMode === 'capitan-otaku'
          ? {
              captainWinMode: createCaptainWinMode,
              captainRounds: createCaptainRounds,
              captainTargetScore: createCaptainTargetScore,
              captainTurnSeconds: createCaptainTurnSeconds,
            }
          : {}),
        ...(activeAvatarId ? { avatarId: activeAvatarId } : {}),
      });
    });
  };

  const handleJoinRoom = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinCodeInput.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    if (cleaned.length !== 6) {
      setErrorBanner('Ingresa un código de sala válido de 6 caracteres.');
      return;
    }
    setErrorBanner(null);
    const targetMode = roomPreview?.exists && roomPreview.mode ? roomPreview.mode : createMode;
    onlineTutorial.triggerIfUnseen(
      targetMode === 'capitan-otaku' ? 'versus' : targetMode,
      () => {
      setIsConnecting(true);
      clientRef.current?.joinRoom(
        cleaned,
        accountUsername || joinNameInput.trim() || 'Invitado',
        activeAvatarId
      );
    });
  };

  const handleCancelConnecting = () => {
    soundEngine.play('select');
    clientRef.current?.cancelPendingConnect();
    setIsConnecting(false);
    setIsServerWaking(false);
  };

  const scheduleCopyReset = useCallback((target: 'link' | 'code') => {
    setCopiedTarget(target);
    if (copiedTimeoutRef.current !== null) {
      window.clearTimeout(copiedTimeoutRef.current);
    }
    copiedTimeoutRef.current = window.setTimeout(() => {
      copiedTimeoutRef.current = null;
      setCopiedTarget(null);
    }, 2200);
  }, []);

  const handleCopyInviteLink = useCallback(async () => {
    if (!roomState) return;
    const ok = await copyTextSafely(buildInviteLink(roomState.code));
    if (ok) {
      soundEngine.play('select');
      scheduleCopyReset('link');
    }
  }, [roomState, scheduleCopyReset]);

  const handleCopyCode = useCallback(async () => {
    if (!roomState) return;
    const ok = await copyTextSafely(roomState.code);
    if (ok) {
      soundEngine.play('select');
      scheduleCopyReset('code');
    }
  }, [roomState, scheduleCopyReset]);

  const handleSubmitAnswer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isMyTurn || !roomState || roomState.isValidating || roomState.ascendingLevel !== null) {
      return;
    }
    const trimmed = answerInput.trim();
    if (!trimmed) return;
    clientRef.current?.submitAnswer(trimmed);
  };

  const handleLeaveAndExit = () => {
    soundEngine.play('select');
    clientRef.current?.leaveRoom();
    setCredentials(null);
    setRoomState(null);
    setChatMessages([]);
    setInGameChatOpen(false);
    setInGameChatUnread(0);
    setVersusPrivateFeedback(null);
    syncRoomUrlParam(null);
    onExit();
  };

  const handleSpectateLeave = () => {
    soundEngine.play('select');
    clientRef.current?.spectateLeaveVersus();
    setCredentials(null);
    setRoomState(null);
    setChatMessages([]);
    setInGameChatOpen(false);
    setInGameChatUnread(0);
    setVersusPrivateFeedback(null);
    syncRoomUrlParam(null);
    onExit();
  };

  const handleToggleInGameChat = () => {
    setInGameChatOpen((prev) => {
      const next = !prev;
      if (next) setInGameChatUnread(0);
      return next;
    });
  };

  const handleSubmitVersusAnswer = (roundId: number, answer: string) => {
    clientRef.current?.submitVersusAnswer(roundId, answer);
  };

  const handleVoteVersusRematch = (accept: boolean) => {
    soundEngine.play('select');
    clientRef.current?.voteVersusRematch(accept);
  };

  const handleSubmitTowerRushAnswer = (floor: number, answer: string) => {
    clientRef.current?.submitTowerRushAnswer(floor, answer);
  };

  const handleVoteTowerRushRematch = (accept: boolean) => {
    soundEngine.play('select');
    clientRef.current?.voteTowerRushRematch(accept);
  };

  const towerTiers: TowerTierInfo[] = useMemo(() => {
    if (!roomState) return [];
    return roomState.floors.map((f) => ({
      level: f.level,
      status: f.status,
      answer: f.answer,
      team: f.team,
      playerCode:
        f.playerSlot !== undefined ? SURVIVAL_SEAT_META[f.playerSlot].code : undefined,
    }));
  }, [roomState]);

  const completedInTower = useMemo(
    () => roomState?.floors.filter((f) => f.status === 'completed').length ?? 0,
    [roomState]
  );

  const activeSeatMeta =
    SURVIVAL_SEAT_META[(activePlayer?.slot ?? 0) as SurvivalSeatSlot];

  const activeTextAccent =
    roomState?.mode === 'versus'
      ? activePlayer?.team === 'red'
        ? 'text-[#F2ACA6]'
        : 'text-[#77D8D5]'
      : activeSeatMeta.textAccentClass;

  const onlineHeaderIconName =
    roomState?.mode === 'versus'
      ? activePlayer?.team === 'red'
        ? 'flame'
        : 'shield'
      : activeSeatMeta.iconName;

  const onlineCountdownHeaderLeft = useMemo(() => {
    if (!roomState) return null;
    return (
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <PixelIcon name={onlineHeaderIconName} size={18} />
          <span
            className={`font-pixel-title text-xs sm:text-sm px-text-shadow truncate ${
              isMyTurn ? 'text-[#F0C66A]' : activeTextAccent
            }`}
          >
            {isMyTurn
              ? '¡ES TU TURNO!'
              : `TURNO DE ${(activePlayer?.name ?? '...').toUpperCase()}`}
          </span>
        </div>
        <p className="mt-1 font-pixel-hud text-lg leading-none text-[#D8CCB6] uppercase">
          PISO {roomState.activeFloorNumber} ·{' '}
          {roomState.currentQuestion?.difficulty ??
            getDifficultyForLevel(roomState.activeFloorNumber)}{' '}
          ·{' '}
          {getInfiniteTierLabel(
            roomState.currentQuestion?.trapTier ?? 'bait'
          ).toUpperCase()}
        </p>
      </div>
    );
  }, [
    roomState?.activeFloorNumber,
    roomState?.currentQuestion?.difficulty,
    roomState?.currentQuestion?.trapTier,
    onlineHeaderIconName,
    isMyTurn,
    activeTextAccent,
    activePlayer?.name,
  ]);

  /* ==========================================================================
     VIEW 1: CREATE OR JOIN ONLINE ROOM HUB
     ========================================================================== */
  if (!roomState || !credentials) {
    const hasInviteCode = normalizedInitialCode.length === 6;

    return (
      <div className="app-screen-shell relative w-full bg-[#101426] text-[#F2E8D5] flex flex-col">
        <PixelSceneBackdrop variant="select" dimLevel="medium" />

        {/* Top Bar */}
        <header className="safe-top-bar relative z-10 border-b-4 border-[#080B16] bg-[#151B32]/95 px-4 py-3 sm:px-8">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleLeaveAndExit}
              className="rpg-btn rpg-btn-slate min-h-[44px] px-4 py-2 font-pixel-body text-sm sm:text-base font-bold"
            >
              <PixelIcon name="arrowLeft" size={16} />
              VOLVER
            </button>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onToggleSound}
                aria-label={soundEnabled ? 'Silenciar sonido' : 'Activar sonido'}
                className="rpg-btn rpg-btn-slate h-11 w-11 p-0"
              >
                <PixelIcon name={soundEnabled ? 'soundOn' : 'soundOff'} size={18} />
              </button>
              <button
                type="button"
                onClick={onOpenSettings}
                aria-label="Abrir configuración"
                className="rpg-btn rpg-btn-slate h-11 w-11 p-0"
              >
                <PixelIcon name="gear" size={18} />
              </button>
            </div>
          </div>
        </header>

        <main className="keyboard-safe-main relative z-10 mx-auto flex w-full max-w-5xl flex-1 flex-col justify-start lg:justify-center px-4 py-5 sm:px-8 sm:py-10">
          <div className="max-w-2xl">
            <p className="inline-flex items-center gap-2 font-pixel-hud text-xl tracking-[0.16em] text-[#77D8D5] px-text-shadow uppercase">
              <PixelIcon name="swords" size={18} />
              MULTIJUGADOR A DISTANCIA · SALAS EN VIVO
            </p>
            <h1 className="mt-1.5 font-pixel-title text-xl sm:text-2xl lg:text-3xl leading-[1.4] text-[#F0C66A] px-text-shadow-lg">
              {hasInviteCode ? 'INVITACIÓN A SALA' : 'SALAS ONLINE'}
            </h1>
          </div>

          {isConnecting && isServerWaking && (
            <div
              role="status"
              aria-live="polite"
              className="rpg-panel-gold mt-5 flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="space-y-1">
                <p className="font-pixel-hud text-lg tracking-wider text-[#F0C66A] uppercase">
                  DESPERTANDO EL SERVIDOR ONLINE...
                </p>
                <p className="font-pixel-body text-sm text-[#D8CCB6]">
                  En el plan gratuito esto puede tardar entre 20 y 50 segundos tras inactividad. Tu sala se conectará automáticamente.
                </p>
              </div>
              <button
                type="button"
                onClick={handleCancelConnecting}
                className="rpg-btn rpg-btn-slate min-h-[44px] shrink-0 px-4 py-2 font-pixel-body text-sm font-bold"
              >
                CANCELAR
              </button>
            </div>
          )}

          {errorBanner && (
            <div
              role="alert"
              className="rpg-panel-coral mt-5 flex items-center gap-3 px-4 py-3 font-pixel-body text-sm sm:text-base font-bold text-[#F2ACA6]"
            >
              <PixelIcon name="alert" size={20} />
              <span>{errorBanner}</span>
            </div>
          )}

          <div className="mt-7 grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* JOIN ROOM PANEL (ordered first when opened from an invite URL) */}
            <section
              className={`rpg-panel-cyan flex flex-col justify-between p-5 sm:p-6 ${
                hasInviteCode ? 'order-1' : 'order-2'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-pixel-hud text-xl tracking-[0.14em] text-[#77D8D5] uppercase">
                    UNIRSE POR LINK O CÓDIGO
                  </span>
                  <PixelIcon name="play" size={20} />
                </div>

                <h2 className="mt-2 font-pixel-title text-base sm:text-lg text-[#FFFDF7] px-text-shadow">
                  ENTRAR A UNA SALA
                </h2>

                {/* Live Room Preview Card when 6-char code is entered */}
                {joinCodeInput.length === 6 && (
                  <div className="rpg-inset mt-4 px-4 py-3">
                    {loadingPreview ? (
                      <p className="font-pixel-body text-sm text-[#AEBAD0]">
                        Buscando sala {joinCodeInput}...
                      </p>
                    ) : roomPreview?.serverWaking ? (
                      <p className="font-pixel-body text-sm text-[#F0C66A]">
                        Despertando el servidor online para verificar la sala {joinCodeInput}... Reintentando automáticamente.
                      </p>
                    ) : roomPreview?.exists ? (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-pixel-hud text-xl leading-none text-[#F0C66A]">
                            SALA {roomPreview.code} ·{' '}
                            {roomPreview.mode === 'versus'
                              ? 'VERSUS'
                              : roomPreview.mode === 'tower-rush'
                                ? 'TOWER RUSH'
                                : roomPreview.mode === 'capitan-otaku'
                                  ? 'CAPITÁN OTAKU'
                                  : 'SUPERVIVENCIA'}
                          </span>
                          <span className="font-pixel-hud text-lg leading-none text-[#77D8D5]">
                            {roomPreview.playerCount}/{roomPreview.maxPlayers} JUG.
                          </span>
                        </div>
                        <p className="font-pixel-body text-sm text-[#D8CCB6]">
                          Anfitrión:{' '}
                          <strong className="text-[#FFFDF7]">
                            {roomPreview.hostName}
                          </strong>{' '}
                          ·{' '}
                          {roomPreview.canJoin
                            ? 'Lista para unirse'
                            : roomPreview.phase !== 'lobby'
                              ? 'Partida en curso'
                              : 'Sala llena'}
                        </p>
                      </div>
                    ) : (
                      <p className="font-pixel-body text-sm text-[#F2ACA6]">
                        No existe una sala activa con el código {joinCodeInput}.
                      </p>
                    )}
                  </div>
                )}

                <form onSubmit={handleJoinRoom} className="mt-5 space-y-4">
                  <div>
                    <label
                      htmlFor="join-room-code"
                      className="block font-pixel-hud text-lg tracking-wider text-[#D8CCB6] uppercase"
                    >
                      CÓDIGO DE SALA (6 LETRAS)
                    </label>
                    <input
                      id="join-room-code"
                      data-testid="online-join-code-input"
                      type="text"
                      maxLength={6}
                      autoComplete="off"
                      spellCheck={false}
                      value={joinCodeInput}
                      onChange={(e) =>
                        setJoinCodeInput(
                          e.target.value
                            .toUpperCase()
                            .replace(/[^A-Z0-9]/g, '')
                            .slice(0, 6)
                        )
                      }
                      placeholder="EJ: K7P4M9"
                      className="rpg-input mt-1.5 h-12 w-full px-4 font-pixel-hud text-2xl tracking-[0.22em] uppercase"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="join-player-name"
                      className="block font-pixel-hud text-lg tracking-wider text-[#D8CCB6] uppercase"
                    >
                      TU NOMBRE EN LA PARTIDA
                    </label>
                    {accountUsername ? (
                      <div
                        data-testid="online-authenticated-username-join"
                        className="rpg-inset mt-1.5 flex h-12 items-center justify-between px-4"
                      >
                        <span className="font-pixel-body text-base font-bold text-[#FFFDF7]">
                          {accountUsername}
                        </span>
                        <span className="font-pixel-hud text-xs tracking-wider text-[#77D8D5] uppercase">
                          Cuenta
                        </span>
                      </div>
                    ) : (
                      <input
                        id="join-player-name"
                        data-testid="online-join-name-input"
                        type="text"
                        maxLength={18}
                        value={joinNameInput}
                        onChange={(e) => setJoinNameInput(e.target.value)}
                        placeholder="Ej: Sasuke, Nami, Gojo..."
                        className="rpg-input mt-1.5 h-12 w-full px-4 font-pixel-body text-base font-bold"
                      />
                    )}
                  </div>

                  <button
                    type="submit"
                    data-testid="online-join-submit-btn"
                    disabled={isConnecting || joinCodeInput.length !== 6}
                    className="rpg-btn rpg-btn-gold min-h-[52px] w-full px-3 py-2.5 font-pixel-title text-xs sm:text-sm tracking-wider disabled:opacity-55"
                  >
                    <PixelIcon name="play" size={18} tone="dark" />
                    {isConnecting ? 'CONECTANDO...' : 'UNIRSE A LA SALA'}
                  </button>
                </form>
              </div>
            </section>

            {/* CREATE ROOM PANEL */}
            <section
              className={`rpg-panel-gold flex flex-col justify-between p-5 sm:p-6 ${
                hasInviteCode ? 'order-2' : 'order-1'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-pixel-hud text-xl tracking-[0.14em] text-[#F0C66A] uppercase">
                    {initialVisibility === 'public'
                      ? 'SALA PÚBLICA · DIRECTORIO'
                      : 'ANFITRIÓN · LINK COMPARTIBLE'}
                  </span>
                  <PixelIcon name="crown" size={20} />
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <h2 className="font-pixel-title text-base sm:text-lg text-[#FFFDF7] px-text-shadow">
                    {initialVisibility === 'public'
                      ? 'CREAR SALA PÚBLICA'
                      : 'CREAR SALA NUEVA'}
                  </h2>
                  {initialVisibility === 'public' && (
                    <span
                      data-testid="online-create-public-badge"
                      className="border border-[#33B57E]/70 bg-[#122D23] px-2 py-0.5 font-pixel-hud text-xs text-[#7FE0B4]"
                    >
                      PÚBLICA
                    </span>
                  )}
                </div>

                <form onSubmit={handleCreateRoom} className="mt-5 space-y-4">
                  <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-pixel-hud text-lg tracking-wider text-[#D8CCB6] uppercase">
                    MODALIDAD DE LA SALA
                  </span>
                  {createMode !== 'capitan-otaku' && (
                    <button
                      type="button"
                      data-testid="online-mode-how-to-play-btn"
                      onClick={() => onlineTutorial.openManual(createMode)}
                      className="rounded border border-[#5A6C8F] bg-[#1A2236] px-2 py-0.5 font-pixel-title text-[9px] uppercase text-[#E9DFC9] hover:brightness-110"
                    >
                      Cómo jugar
                    </button>
                  )}
                </div>
                    <div className="mt-1.5 grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <button
                        type="button"
                        data-testid="online-mode-versus-btn"
                        aria-pressed={createMode === 'versus'}
                        onClick={() => {
                          soundEngine.play('select');
                          setCreateMode('versus');
                        }}
                        className={`rpg-btn min-h-[48px] px-2 py-2 font-pixel-body text-xs sm:text-sm font-bold ${
                          createMode === 'versus'
                            ? 'rpg-btn-red'
                            : 'rpg-btn-slate opacity-80'
                        }`}
                      >
                        <PixelIcon name="swords" size={16} />
                        VERSUS
                      </button>

                      <button
                        type="button"
                        data-testid="online-mode-survival-btn"
                        aria-pressed={createMode === 'survival'}
                        onClick={() => {
                          soundEngine.play('select');
                          setCreateMode('survival');
                        }}
                        className={`rpg-btn min-h-[48px] px-2 py-2 font-pixel-body text-xs sm:text-sm font-bold ${
                          createMode === 'survival'
                            ? 'rpg-btn-emerald'
                            : 'rpg-btn-slate opacity-80'
                        }`}
                      >
                        <PixelIcon name="heart" size={16} />
                        SUPERV.
                      </button>

                      <button
                        type="button"
                        data-testid="online-mode-tower-rush-btn"
                        aria-pressed={createMode === 'tower-rush'}
                        onClick={() => {
                          soundEngine.play('select');
                          setCreateMode('tower-rush');
                        }}
                        className={`rpg-btn min-h-[48px] px-2 py-2 font-pixel-body text-xs sm:text-sm font-bold ${
                          createMode === 'tower-rush'
                            ? 'rpg-btn-gold'
                            : 'rpg-btn-slate opacity-80'
                        }`}
                      >
                        <PixelIcon
                          name="crown"
                          size={16}
                          tone={createMode === 'tower-rush' ? 'dark' : 'default'}
                        />
                        TOWER RUSH
                      </button>

                      <button
                        type="button"
                        data-testid="online-mode-capitan-otaku-btn"
                        aria-pressed={createMode === 'capitan-otaku'}
                        onClick={() => {
                          soundEngine.play('select');
                          setCreateMode('capitan-otaku');
                        }}
                        className={`rpg-btn min-h-[48px] px-2 py-2 font-pixel-body text-xs sm:text-sm font-bold ${
                          createMode === 'capitan-otaku'
                            ? 'rpg-btn-gold'
                            : 'rpg-btn-slate opacity-80'
                        }`}
                      >
                        <PixelIcon
                          name="flag"
                          size={16}
                          tone={createMode === 'capitan-otaku' ? 'dark' : 'default'}
                        />
                        CAPITÁN
                      </button>
                    </div>
                  </div>

                  {createMode === 'tower-rush' && (
                    <div>
                      <span className="block font-pixel-hud text-lg tracking-wider text-[#D8CCB6] uppercase">
                        LONGITUD DE TORRE
                      </span>
                      <div className="mt-1.5 grid grid-cols-2 gap-2.5">
                        {([7, 10] as const).map((floors) => (
                          <button
                            key={floors}
                            type="button"
                            data-testid={`online-create-floors-${floors}-btn`}
                            aria-pressed={createTowerFloors === floors}
                            onClick={() => {
                              soundEngine.play('select');
                              setCreateTowerFloors(floors);
                            }}
                            className={`rpg-btn min-h-[44px] px-3 py-2 font-pixel-body text-sm font-bold ${
                              createTowerFloors === floors
                                ? 'rpg-btn-gold'
                                : 'rpg-btn-slate opacity-80'
                            }`}
                          >
                            {floors} pisos
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {createMode === 'capitan-otaku' && (
                    <div data-testid="online-create-captain-format-selector" className="space-y-2.5">
                      <div>
                        <span className="block font-pixel-hud text-lg tracking-wider text-[#D8CCB6] uppercase">
                          FORMATO
                        </span>
                        <div className="mt-1.5 grid grid-cols-2 gap-2.5">
                          {([
                            { id: 'rounds', label: 'Por rondas' },
                            { id: 'points', label: 'Por puntos' },
                          ] as const).map((option) => (
                            <button
                              key={option.id}
                              type="button"
                              data-testid={`online-create-captain-mode-${option.id}-btn`}
                              aria-pressed={createCaptainWinMode === option.id}
                              onClick={() => {
                                soundEngine.play('select');
                                setCreateCaptainWinMode(option.id);
                              }}
                              className={`rpg-btn min-h-[44px] px-3 py-2 font-pixel-body text-sm font-bold ${
                                createCaptainWinMode === option.id
                                  ? 'rpg-btn-gold'
                                  : 'rpg-btn-slate opacity-80'
                              }`}
                            >
                              {option.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      {createCaptainWinMode === 'rounds' ? (
                        <div>
                          <span className="block font-pixel-hud text-base tracking-wider text-[#D8CCB6] uppercase">
                            RONDAS ({createCaptainRounds})
                          </span>
                          <div className="mt-1.5 grid grid-cols-6 gap-1.5">
                            {([5, 6, 7, 8, 9, 10] as const).map((rounds) => (
                              <button
                                key={rounds}
                                type="button"
                                data-testid={`online-create-captain-rounds-${rounds}-btn`}
                                aria-pressed={createCaptainRounds === rounds}
                                onClick={() => {
                                  soundEngine.play('select');
                                  setCreateCaptainRounds(rounds);
                                }}
                                className={`rpg-btn min-h-[40px] px-1 py-1.5 font-pixel-body text-sm font-bold ${
                                  createCaptainRounds === rounds
                                    ? 'rpg-btn-gold'
                                    : 'rpg-btn-slate opacity-80'
                                }`}
                              >
                                {rounds}
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <div>
                          <span className="block font-pixel-hud text-base tracking-wider text-[#D8CCB6] uppercase">
                            META ({createCaptainTargetScore} pts)
                          </span>
                          <div className="mt-1.5 grid grid-cols-4 gap-2">
                            {([15, 20, 25, 30] as const).map((target) => (
                              <button
                                key={target}
                                type="button"
                                data-testid={`online-create-captain-target-${target}-btn`}
                                aria-pressed={createCaptainTargetScore === target}
                                onClick={() => {
                                  soundEngine.play('select');
                                  setCreateCaptainTargetScore(target);
                                }}
                                className={`rpg-btn min-h-[40px] px-1 py-1.5 font-pixel-body text-sm font-bold ${
                                  createCaptainTargetScore === target
                                    ? 'rpg-btn-gold'
                                    : 'rpg-btn-slate opacity-80'
                                }`}
                              >
                                {target}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      <div>
                        <span className="block font-pixel-hud text-base tracking-wider text-[#D8CCB6] uppercase">
                          TIEMPO POR TURNO ({createCaptainTurnSeconds}s)
                        </span>
                        <div className="mt-1.5 grid grid-cols-4 gap-2">
                          {([15, 20, 25, 30] as const).map((seconds) => (
                            <button
                              key={seconds}
                              type="button"
                              data-testid={`online-create-captain-turn-${seconds}-btn`}
                              aria-pressed={createCaptainTurnSeconds === seconds}
                              onClick={() => {
                                soundEngine.play('select');
                                setCreateCaptainTurnSeconds(seconds);
                              }}
                              className={`rpg-btn min-h-[40px] px-1 py-1.5 font-pixel-body text-sm font-bold ${
                                createCaptainTurnSeconds === seconds
                                  ? 'rpg-btn-gold'
                                  : 'rpg-btn-slate opacity-80'
                              }`}
                            >
                              {seconds}s
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="create-player-name"
                      className="block font-pixel-hud text-lg tracking-wider text-[#D8CCB6] uppercase"
                    >
                      TU NOMBRE DE ANFITRIÓN
                    </label>
                    {accountUsername ? (
                      <div
                        data-testid="online-authenticated-username-create"
                        className="rpg-inset mt-1.5 flex h-12 items-center justify-between px-4"
                      >
                        <span className="font-pixel-body text-base font-bold text-[#FFFDF7]">
                          {accountUsername}
                        </span>
                        <span className="font-pixel-hud text-xs tracking-wider text-[#77D8D5] uppercase">
                          Cuenta
                        </span>
                      </div>
                    ) : (
                      <input
                        id="create-player-name"
                        data-testid="online-create-name-input"
                        type="text"
                        maxLength={18}
                        value={hostNameInput}
                        onChange={(e) => setHostNameInput(e.target.value)}
                        placeholder="Jugador 1"
                        className="rpg-input mt-1.5 h-12 w-full px-4 font-pixel-body text-base font-bold"
                      />
                    )}
                  </div>

                  <p className="font-pixel-body text-xs sm:text-sm leading-relaxed text-[#D8CCB6]">
                    {createMode === 'versus'
                      ? 'Duelo simultáneo de 2 a 4 jugadores: todos responden la misma pregunta, ascienden juntos por la torre y sellan respuestas válidas.'
                      : createMode === 'tower-rush'
                        ? `Carrera de velocidad de ${createTowerFloors} pisos: todos reciben las mismas preguntas y gana quien complete la torre primero.`
                        : createMode === 'capitan-otaku'
                          ? `2–4 jugadores apuestan a bordo sin pasarse. ${
                              createCaptainWinMode === 'points'
                                ? `Meta ${createCaptainTargetScore} pts`
                                : `${createCaptainRounds} rondas`
                            }, ${createCaptainTurnSeconds}s por turno.`
                          : 'Batalla de 2 a 4 amigos con vidas y ruleta de temáticas sincronizada. Quien pierde una vida bloquea la torre y gira la ruleta.'}
                  </p>

                  <button
                    type="submit"
                    data-testid="online-create-submit-btn"
                    disabled={isConnecting}
                    className="rpg-btn rpg-btn-gold min-h-[52px] w-full px-3 py-2.5 font-pixel-title text-xs sm:text-sm tracking-wider disabled:opacity-55"
                  >
                    <PixelIcon name="crown" size={18} tone="dark" />
                    {isConnecting ? 'CREANDO SALA...' : 'CREAR SALA Y OBTENER LINK'}
                  </button>
                </form>
              </div>
            </section>
          </div>

          {/* Compact Tournament section inside the existing Online entry screen (no separate screen) */}
          <div className="mt-5" data-testid="online-tournament-section">
            {tournamentState ? (
              <TournamentBracketPanel
                tournament={tournamentState}
                currentAccountPlayerId={accountPlayerId}
                assignment={tournamentAssignment}
                errorMessage={tournamentError}
                onStartTournament={(tid) => clientRef.current?.startTournament(tid)}
                onLeaveTournament={(tid) => {
                  clientRef.current?.leaveTournament(tid);
                  setTournamentState(null);
                  setTournamentAssignment(null);
                }}
                onEnterAssignedMatch={(assigned) => {
                  clientRef.current?.joinRoom(
                    assigned.roomCode,
                    accountUsername || hostNameInput.trim() || joinNameInput.trim() || 'Jugador',
                    activeAvatarId
                  );
                }}
                onCloseView={() => {
                  setTournamentState(null);
                  setTournamentError(null);
                }}
              />
            ) : (
              <section className="rpg-panel p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <PixelIcon name="trophy" size={18} />
                    <h2 className="font-pixel-title text-xs sm:text-sm uppercase tracking-wider text-[#F4D06F]">
                      Torneo Online
                    </h2>
                    <button
                      type="button"
                      data-testid="tournament-how-to-play-btn"
                      onClick={() => onlineTutorial.openManual('tournament')}
                      className="rounded border border-[#5A6C8F] bg-[#1A2236] px-2 py-0.5 font-pixel-title text-[9px] uppercase text-[#E9DFC9] hover:brightness-110"
                    >
                      Cómo jugar
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {([4, 8, 16] as const).map((cap) => (
                      <button
                        key={cap}
                        type="button"
                        data-testid={`tournament-cap-${cap}-btn`}
                        onClick={() => setTournamentCapacity(cap)}
                        className={`rounded px-2.5 py-1 font-pixel-title text-[10px] uppercase ${
                          tournamentCapacity === cap
                            ? 'bg-[#F4D06F] text-[#161B26]'
                            : 'bg-[#1B2230] text-[#9FB4D1]'
                        }`}
                      >
                        {cap} jug.
                      </button>
                    ))}
                    <button
                      type="button"
                      data-testid="tournament-create-btn"
                      onClick={() => {
                        setTournamentError(null);
                        onlineTutorial.triggerIfUnseen('tournament', () => {
                          clientRef.current?.createTournament({
                            topicId: ALL_TOPICS[0].id,
                            maxPlayers: tournamentCapacity,
                          });
                        });
                      }}
                      className="rpg-btn rpg-btn-gold px-3 py-1.5 font-pixel-title text-[11px] uppercase"
                    >
                      Crear torneo
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={tournamentCodeInput}
                    onChange={(e) =>
                      setTournamentCodeInput(
                        e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12)
                      )
                    }
                    placeholder="Código torneo"
                    data-testid="tournament-code-input"
                    className="rpg-inset min-w-[160px] flex-1 px-3 py-2 font-pixel-title text-xs tracking-widest text-[#FFFDF7] uppercase placeholder:text-[#6B7A94]"
                  />
                  <button
                    type="button"
                    data-testid="tournament-join-btn"
                    disabled={tournamentCodeInput.trim().length < 4}
                    onClick={() => {
                      setTournamentError(null);
                      onlineTutorial.triggerIfUnseen('tournament', () => {
                        clientRef.current?.joinTournament(tournamentCodeInput);
                      });
                    }}
                    className="rpg-inset px-3 py-2 font-pixel-title text-[11px] uppercase text-[#77D8D5] hover:brightness-110 disabled:opacity-40"
                  >
                    Unirse
                  </button>
                  <button
                    type="button"
                    data-testid="tournament-spectate-btn"
                    disabled={tournamentCodeInput.trim().length < 4}
                    onClick={() => {
                      setTournamentError(null);
                      clientRef.current?.spectateTournament(tournamentCodeInput);
                    }}
                    className="rpg-inset px-3 py-2 font-pixel-title text-[11px] uppercase text-[#C9D3E6] hover:brightness-110 disabled:opacity-40"
                  >
                    Ver
                  </button>
                </div>

                {tournamentError && (
                  <p
                    data-testid="tournament-entry-error"
                    className="font-pixel-body text-xs text-[#FCA5A5]"
                  >
                    {tournamentError}
                  </p>
                )}
              </section>
            )}
          </div>
        </main>
        <ModeTutorialOverlay
          open={onlineTutorial.open}
          tutorial={onlineTutorial.tutorial}
          onComplete={onlineTutorial.handleComplete}
          onSkip={onlineTutorial.handleSkip}
        />
      </div>
    );
  }

  /* ==========================================================================
     VIEW 2: ONLINE LOBBY (INVITE LINK + PLAYERS + HOST CONFIG)
     ========================================================================== */
  if (roomState.phase === 'lobby') {
    const maxPlayers = 4;
    const canStart = isHost && roomState.players.length >= 2;
    const inviteUrl = buildInviteLink(roomState.code);

    const roulettePoolSelector = (
      <div data-testid="online-lobby-pool-filter-selector">
        <span className="block font-pixel-hud text-lg text-[#D8CCB6] uppercase">
          RULETA DE TEMAS
        </span>
        <div className="mt-1.5 grid grid-cols-3 gap-2">
          {(
            [
              ['all', 'TODAS'],
              ['franchise', 'ANIMES'],
              ['category', 'GÉNEROS'],
            ] as Array<[RoulettePoolFilter, string]>
          ).map(([filter, label]) => (
            <button
              key={filter}
              type="button"
              data-testid={`online-lobby-pool-filter-${filter}-btn`}
              disabled={!isHost}
              aria-pressed={roomState.poolFilter === filter}
              onClick={() => {
                soundEngine.play('select');
                clientRef.current?.updateSettings({
                  poolFilter: filter,
                });
              }}
              className={`rpg-btn min-h-[44px] px-2 py-2 font-pixel-body text-xs sm:text-sm font-bold disabled:opacity-75 ${
                roomState.poolFilter === filter
                  ? 'rpg-btn-gold'
                  : 'rpg-btn-slate'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    );

    return (
      <div className="app-screen-shell relative w-full bg-[#101426] text-[#F2E8D5] flex flex-col">
        <PixelSceneBackdrop variant="select" dimLevel="medium" />

        <header className="safe-top-bar relative z-10 border-b-4 border-[#080B16] bg-[#151B32]/95 px-4 py-3 sm:px-8">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleLeaveAndExit}
              className="rpg-btn rpg-btn-slate min-h-[44px] px-4 py-2 font-pixel-body text-sm sm:text-base font-bold"
            >
              <PixelIcon name="arrowLeft" size={16} />
              SALIR DE SALA
            </button>

            <div className="flex items-center gap-2.5">
              <div className="rpg-inset px-3 py-1.5 font-pixel-hud text-xl leading-none text-[#F0C66A]">
                SALA {roomState.code}
              </div>
              <button
                type="button"
                onClick={onToggleSound}
                aria-label={soundEnabled ? 'Silenciar sonido' : 'Activar sonido'}
                className="rpg-btn rpg-btn-slate h-11 w-11 p-0"
              >
                <PixelIcon name={soundEnabled ? 'soundOn' : 'soundOff'} size={18} />
              </button>
            </div>
          </div>
        </header>

        <main className="keyboard-safe-main relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col justify-start lg:justify-center px-4 py-5 sm:px-8 sm:py-8">
          {errorBanner && (
            <div
              role="alert"
              className="rpg-panel-coral mb-4 flex items-center gap-3 px-4 py-3 font-pixel-body text-sm font-bold text-[#F2ACA6]"
            >
              <PixelIcon name="alert" size={18} />
              <span>{errorBanner}</span>
            </div>
          )}

          {isReconnecting && (
            <div
              role="status"
              aria-live="polite"
              className="rpg-panel-gold mb-4 flex items-center gap-3 px-4 py-2.5 font-pixel-body text-sm font-bold text-[#FCE6A6]"
            >
              <PixelIcon name="hourglass" size={18} className="animate-px-float" />
              <span>Reconectando a la sala {roomState.code}...</span>
            </div>
          )}

          <p role="status" aria-live="polite" className="sr-only">
            {copiedTarget === 'link'
              ? 'Enlace de invitación copiado.'
              : copiedTarget === 'code'
                ? 'Código de sala copiado.'
                : ''}
          </p>

          {/* Share Invite Link Banner */}
          <section className="rpg-panel-gold p-5 sm:p-6">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="min-w-0">
                <p className="font-pixel-hud text-xl tracking-[0.14em] text-[#F0C66A] uppercase">
                  COMPARTE ESTE ENLACE CON TUS AMIGOS
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-3">
                  <span
                    data-testid="online-lobby-code"
                    className="font-pixel-title text-2xl sm:text-3xl tracking-[0.22em] text-[#FFFDF7] px-text-shadow-lg"
                  >
                    {roomState.code}
                  </span>
                  <span className="rpg-inset px-3 py-1 font-pixel-body text-xs sm:text-sm text-[#77D8D5] break-all">
                    {inviteUrl}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  data-testid="online-copy-link-btn"
                  onClick={handleCopyInviteLink}
                  className="rpg-btn rpg-btn-gold min-h-[48px] px-5 py-2 font-pixel-title text-xs tracking-wider"
                >
                  <PixelIcon
                    name={copiedTarget === 'link' ? 'check' : 'send'}
                    size={16}
                    tone="dark"
                  />
                  {copiedTarget === 'link' ? '¡LINK COPIADO!' : 'COPIAR LINK'}
                </button>

                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="rpg-btn rpg-btn-slate min-h-[48px] px-4 py-2 font-pixel-body text-sm font-bold"
                >
                  <PixelIcon
                    name={copiedTarget === 'code' ? 'check' : 'scroll'}
                    size={16}
                  />
                  {copiedTarget === 'code' ? '¡COPIADO!' : 'COPIAR CÓDIGO'}
                </button>
              </div>
            </div>
          </section>

          <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
            {/* LEFT: Connected Players Roster */}
            <section className="rpg-panel-cyan p-5 sm:p-6">
              <div className="flex items-center justify-between gap-2 border-b-2 border-[#394D70] pb-3">
                <h2 className="font-pixel-title text-sm text-[#77D8D5] px-text-shadow">
                  JUGADORES EN SALA
                </h2>
                <span className="font-pixel-hud text-2xl leading-none text-[#F0C66A]">
                  {roomState.players.length}/{maxPlayers}
                </span>
              </div>

              <div className="mt-4 space-y-3">
                {Array.from({ length: maxPlayers }, (_, idx) => {
                  const slot = idx as SurvivalSeatSlot;
                  const player = roomState.players.find((p) => p.slot === slot);
                  const seatMeta = SURVIVAL_SEAT_META[slot];
                  const isMe = player?.id === credentials.playerId;

                  if (!player) {
                    return (
                      <div
                        key={slot}
                        className="rpg-inset flex items-center justify-between px-4 py-3.5 opacity-60"
                      >
                        <div className="flex items-center gap-3">
                          <PixelIcon name={seatMeta.iconName} size={20} />
                          <span className="font-pixel-body text-sm sm:text-base text-[#AEBAD0]">
                            {`Esperando Jugador ${slot + 1}...`}
                          </span>
                        </div>
                        <span className="font-pixel-hud text-lg text-[#8993A8]">
                          LIBRE
                        </span>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={player.id}
                      data-testid={`online-lobby-player-${slot}`}
                      className={`flex items-center justify-between gap-3 border-2 px-4 py-3 ${
                        isMe
                          ? 'border-[#F0C66A] bg-[#202B49]'
                          : 'border-[#394D70] bg-[#151B32]'
                      }`}
                    >
                      <div className="min-w-0 flex items-center gap-3">
                        <AvatarPortrait
                          avatarId={player.avatarId}
                          size={30}
                          alt=""
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`font-pixel-hud text-xl leading-none ${seatMeta.textAccentClass}`}
                            >
                              {seatMeta.code}
                            </span>
                            <span className="truncate font-pixel-body text-base font-bold text-[#FFFDF7]">
                              {player.name}
                            </span>
                            {isMe && (
                              <span className="font-pixel-hud text-base leading-none text-[#F0C66A]">
                                (TÚ)
                              </span>
                            )}
                            {player.isHost && (
                              <PixelIcon name="crown" size={16} />
                            )}
                          </div>
                          <p className="font-pixel-body text-xs text-[#C4D0E5]">
                            {player.connected ? 'Conectado' : 'Reconectando...'}
                            {roomState.seriesMatchesPlayed > 0
                              ? ` · ${player.wins} ${player.wins === 1 ? 'victoria' : 'victorias'}`
                              : ''}
                          </p>
                        </div>
                      </div>

                      {isHost && !player.isHost && (
                        <button
                          type="button"
                          onClick={() => clientRef.current?.kickPlayer(player.id)}
                          aria-label={`Expulsar a ${player.name}`}
                          className="rpg-btn rpg-btn-slate min-h-[44px] px-3.5 py-2 font-pixel-body text-xs font-bold text-[#F2ACA6]"
                        >
                          SACAR
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Individual Owned-Only Avatar Selector (every player chooses their own unlocked avatar in lobby) */}
              <div className="mt-4">
                <OwnedAvatarQuickPicker
                  selectedAvatarId={
                    roomState.players.find((p) => p.id === credentials.playerId)
                      ?.avatarId ??
                    activeAvatarId ??
                    DEFAULT_AVATAR_ID
                  }
                  unlockedAvatarIds={unlockedAvatarIds ?? [DEFAULT_AVATAR_ID]}
                  onSelectAvatar={(avatarId) => {
                    soundEngine.play('select');
                    clientRef.current?.selectAvatar(avatarId);
                    onSelectAvatar?.(avatarId);
                  }}
                  onlyOwned
                  compact
                  label="TU PERSONAJE EN ESTA SALA"
                  testIdPrefix="online-lobby-avatar"
                />
              </div>
            </section>

            {/* RIGHT: Match Configuration & Launch */}
            <section className="rpg-panel flex flex-col justify-between p-5 sm:p-6">
              <div>
                <div className="flex items-center justify-between gap-2 border-b-2 border-[#394D70] pb-3">
                  <h2 className="font-pixel-title text-sm text-[#F0C66A] px-text-shadow">
                    CONFIGURACIÓN DE PARTIDA
                  </h2>
                  <span className="font-pixel-hud text-lg text-[#77D8D5]">
                    {isHost ? 'ANFITRIÓN' : 'SOLO LECTURA'}
                  </span>
                </div>

                {/* Mode Switcher */}
                <div className="mt-4">
                  <span className="block font-pixel-hud text-lg text-[#D8CCB6] uppercase">
                    MODO DE JUEGO
                  </span>
                  <div className="mt-1.5 grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      disabled={!isHost}
                      aria-pressed={roomState.mode === 'versus'}
                      onClick={() => {
                        soundEngine.play('select');
                        clientRef.current?.updateSettings({ mode: 'versus' });
                      }}
                      className={`rpg-btn min-h-[44px] px-2 py-2 font-pixel-body text-xs sm:text-sm font-bold disabled:opacity-75 ${
                        roomState.mode === 'versus'
                          ? 'rpg-btn-red'
                          : 'rpg-btn-slate opacity-75'
                      }`}
                    >
                      <PixelIcon name="swords" size={16} />
                      VERSUS
                    </button>
                    <button
                      type="button"
                      disabled={!isHost}
                      aria-pressed={roomState.mode === 'survival'}
                      onClick={() => {
                        soundEngine.play('select');
                        clientRef.current?.updateSettings({ mode: 'survival' });
                      }}
                      className={`rpg-btn min-h-[44px] px-2 py-2 font-pixel-body text-xs sm:text-sm font-bold disabled:opacity-75 ${
                        roomState.mode === 'survival'
                          ? 'rpg-btn-emerald'
                          : 'rpg-btn-slate opacity-75'
                      }`}
                    >
                      <PixelIcon name="heart" size={16} />
                      SUPERV.
                    </button>
                    <button
                      type="button"
                      data-testid="online-lobby-mode-tower-rush-btn"
                      disabled={!isHost}
                      aria-pressed={roomState.mode === 'tower-rush'}
                      onClick={() => {
                        soundEngine.play('select');
                        clientRef.current?.updateSettings({ mode: 'tower-rush' });
                      }}
                      className={`rpg-btn min-h-[44px] px-2 py-2 font-pixel-body text-xs sm:text-sm font-bold disabled:opacity-75 ${
                        roomState.mode === 'tower-rush'
                          ? 'rpg-btn-gold'
                          : 'rpg-btn-slate opacity-75'
                      }`}
                    >
                      <PixelIcon
                        name="crown"
                        size={16}
                        tone={roomState.mode === 'tower-rush' ? 'dark' : 'default'}
                      />
                      TOWER RUSH
                    </button>
                    <button
                      type="button"
                      data-testid="online-lobby-mode-capitan-otaku-btn"
                      disabled={!isHost}
                      aria-pressed={roomState.mode === 'capitan-otaku'}
                      onClick={() => {
                        soundEngine.play('select');
                        clientRef.current?.updateSettings({ mode: 'capitan-otaku' });
                      }}
                      className={`rpg-btn min-h-[44px] px-2 py-2 font-pixel-body text-xs sm:text-sm font-bold disabled:opacity-75 ${
                        roomState.mode === 'capitan-otaku'
                          ? 'rpg-btn-gold'
                          : 'rpg-btn-slate opacity-75'
                      }`}
                    >
                      <PixelIcon
                        name="flag"
                        size={16}
                        tone={roomState.mode === 'capitan-otaku' ? 'dark' : 'default'}
                      />
                      CAPITÁN
                    </button>
                  </div>
                </div>

                {/* Mode-specific configuration */}
                {roomState.mode === 'versus' || roomState.mode === 'tower-rush' ? (
                  <div className="mt-4 space-y-4">
                    {roomState.mode === 'tower-rush' && (
                      <div data-testid="online-lobby-tower-floors-selector">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-pixel-hud text-lg text-[#D8CCB6] uppercase">
                            PISOS ({roomState.towerFloors ?? 7})
                          </span>
                          <span className="font-pixel-hud text-xs tracking-wider text-[#9EB2D4] uppercase">
                            {isHost ? 'ANFITRIÓN' : 'BLOQUEADO'}
                          </span>
                        </div>
                        <div className="mt-1.5 grid grid-cols-2 gap-2.5">
                          {([7, 10] as const).map((floors) => {
                            const selected = (roomState.towerFloors ?? 7) === floors;
                            return (
                              <button
                                key={floors}
                                type="button"
                                data-testid={`online-lobby-floors-${floors}-btn`}
                                disabled={!isHost}
                                aria-pressed={selected}
                                onClick={() => {
                                  soundEngine.play('select');
                                  clientRef.current?.updateSettings({
                                    towerFloors: floors,
                                  });
                                }}
                                className={`rpg-btn min-h-[44px] px-3 py-2 font-pixel-body text-sm font-bold disabled:opacity-75 ${
                                  selected
                                    ? 'rpg-btn-gold'
                                    : 'rpg-btn-slate opacity-75'
                                }`}
                              >
                                {floors} pisos
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    <div>
                      <span className="block font-pixel-hud text-lg text-[#D8CCB6] uppercase">
                        SELECCIÓN DE TEMÁTICA
                      </span>
                      <div className="mt-1.5 grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          disabled={!isHost}
                          aria-pressed={roomState.topicMode === 'roulette'}
                          onClick={() =>
                            clientRef.current?.updateSettings({
                              topicMode: 'roulette',
                            })
                          }
                          className={`rpg-btn min-h-[44px] px-3 py-2 font-pixel-body text-sm font-bold disabled:opacity-75 ${
                            roomState.topicMode === 'roulette'
                              ? 'rpg-btn-gold'
                              : 'rpg-btn-slate opacity-75'
                          }`}
                        >
                          <PixelIcon
                            name="roulette"
                            size={16}
                            tone={roomState.topicMode === 'roulette' ? 'dark' : 'default'}
                          />
                          RULETA
                        </button>
                        <button
                          type="button"
                          disabled={!isHost}
                          aria-pressed={roomState.topicMode === 'manual'}
                          onClick={() =>
                            clientRef.current?.updateSettings({
                              topicMode: 'manual',
                            })
                          }
                          className={`rpg-btn min-h-[44px] px-3 py-2 font-pixel-body text-sm font-bold disabled:opacity-75 ${
                            roomState.topicMode === 'manual'
                              ? 'rpg-btn-gold'
                              : 'rpg-btn-slate opacity-75'
                          }`}
                        >
                          <PixelIcon
                            name="grid"
                            size={16}
                            tone={roomState.topicMode === 'manual' ? 'dark' : 'default'}
                          />
                          TEMA FIJO
                        </button>
                      </div>
                    </div>

                    {roomState.topicMode === 'roulette' && roulettePoolSelector}

                    {roomState.topicMode === 'manual' && (
                      <div data-testid="online-fixed-topic-grid">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-pixel-hud text-lg text-[#D8CCB6] uppercase">
                            TEMÁTICA DEL DUELO
                          </span>
                          <span className="font-pixel-hud text-xs tracking-wider text-[#9EB2D4] uppercase">
                            {isHost
                              ? 'ELIGE UN ANIME O CATEGORÍA'
                              : 'ELEGIDA POR EL ANFITRIÓN'}
                          </span>
                        </div>

                        <div className="mt-2 max-h-[340px] space-y-3 overflow-y-auto pr-1">
                          <div>
                            <p className="mb-1.5 font-pixel-hud text-xs tracking-[0.14em] text-[#77D8D5] uppercase">
                              Animes / Franquicias
                            </p>
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              {ALL_TOPICS.filter((t) => t.mode === 'franchise').map(
                                (t) => {
                                  const isSelected = roomState.selectedTopicId === t.id;
                                  return (
                                    <button
                                      key={t.id}
                                      type="button"
                                      disabled={!isHost}
                                      aria-pressed={isSelected}
                                      data-testid={`online-topic-card-${t.id}`}
                                      onClick={() =>
                                        clientRef.current?.updateSettings({
                                          selectedTopicId: t.id,
                                        })
                                      }
                                      className={`rpg-panel group flex w-full items-center gap-3 p-2.5 text-left transition-colors ${
                                        isSelected
                                          ? 'border-[#F0C66A] bg-[#243054] ring-1 ring-[#F0C66A]/60'
                                          : 'hover:bg-[#2A3759]'
                                      } ${isHost ? 'cursor-pointer active:translate-y-[1px]' : 'cursor-default opacity-85'}`}
                                    >
                                      <div
                                        className={`rpg-inset flex h-11 w-11 shrink-0 items-center justify-center ${
                                          isSelected
                                            ? 'border-[#F0C66A]'
                                            : 'group-hover:border-[#39B9D0]'
                                        }`}
                                      >
                                        <TopicPixelIcon topicId={t.id} size={28} />
                                      </div>
                                      <div className="min-w-0 flex-1">
                                        <p className="font-pixel-hud text-xs leading-none tracking-[0.12em] text-[#77D8D5]">
                                          {t.jpKicker}
                                        </p>
                                        <p
                                          className={`mt-1 truncate font-pixel-body text-sm font-bold leading-tight ${
                                            isSelected
                                              ? 'text-[#F0C66A]'
                                              : 'text-[#FFFDF7] group-hover:text-[#F0C66A]'
                                          }`}
                                        >
                                          {t.name}
                                        </p>
                                        <p className="mt-0.5 line-clamp-1 font-pixel-body text-xs text-[#C4D0E5]">
                                          {t.subtitle}
                                        </p>
                                      </div>
                                    </button>
                                  );
                                }
                              )}
                            </div>
                          </div>

                          <div>
                            <p className="mb-1.5 font-pixel-hud text-xs tracking-[0.14em] text-[#77D8D5] uppercase">
                              Categorías de Conocimiento
                            </p>
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              {ALL_TOPICS.filter((t) => t.mode !== 'franchise').map(
                                (t) => {
                                  const isSelected = roomState.selectedTopicId === t.id;
                                  return (
                                    <button
                                      key={t.id}
                                      type="button"
                                      disabled={!isHost}
                                      aria-pressed={isSelected}
                                      data-testid={`online-topic-card-${t.id}`}
                                      onClick={() =>
                                        clientRef.current?.updateSettings({
                                          selectedTopicId: t.id,
                                        })
                                      }
                                      className={`rpg-panel group flex w-full items-center gap-3 p-2.5 text-left transition-colors ${
                                        isSelected
                                          ? 'border-[#F0C66A] bg-[#243054] ring-1 ring-[#F0C66A]/60'
                                          : 'hover:bg-[#2A3759]'
                                      } ${isHost ? 'cursor-pointer active:translate-y-[1px]' : 'cursor-default opacity-85'}`}
                                    >
                                      <div
                                        className={`rpg-inset flex h-11 w-11 shrink-0 items-center justify-center ${
                                          isSelected
                                            ? 'border-[#F0C66A]'
                                            : 'group-hover:border-[#39B9D0]'
                                        }`}
                                      >
                                        <TopicPixelIcon topicId={t.id} size={28} />
                                      </div>
                                      <div className="min-w-0 flex-1">
                                        <p className="font-pixel-hud text-xs leading-none tracking-[0.12em] text-[#77D8D5]">
                                          {t.jpKicker}
                                        </p>
                                        <p
                                          className={`mt-1 truncate font-pixel-body text-sm font-bold leading-tight ${
                                            isSelected
                                              ? 'text-[#F0C66A]'
                                              : 'text-[#FFFDF7] group-hover:text-[#F0C66A]'
                                          }`}
                                        >
                                          {t.name}
                                        </p>
                                        <p className="mt-0.5 line-clamp-1 font-pixel-body text-xs text-[#C4D0E5]">
                                          {t.subtitle}
                                        </p>
                                      </div>
                                    </button>
                                  );
                                }
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Shared Complete Tower Selector (host-controlled in lobby, read-only for guests) */}
                    <div
                      data-testid="online-tower-selector"
                      data-readonly={isHost ? 'false' : 'true'}
                      data-selected-tower={roomState.selectedTowerId}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-pixel-hud text-lg text-[#D8CCB6] uppercase">
                          TORRE DE LA SALA
                        </span>
                        <span className="font-pixel-hud text-xs tracking-wider text-[#9EB2D4] uppercase">
                          {isHost
                            ? 'COMPARTIDA POR TODOS'
                            : 'ELEGIDA POR EL ANFITRIÓN'}
                        </span>
                      </div>
                      <div
                        role="radiogroup"
                        aria-label="Torre compartida de la sala"
                        className="mt-2 grid grid-cols-3 gap-2"
                      >
                        {AVAILABLE_TOWERS.map((tower) => {
                          const isSelected =
                            roomState.selectedTowerId === tower.id;
                          return (
                            <button
                              key={tower.id}
                              type="button"
                              role="radio"
                              aria-checked={isSelected}
                              data-testid={`online-tower-option-${tower.id}`}
                              data-selected={isSelected ? 'true' : 'false'}
                              disabled={!isHost}
                              onClick={() => {
                                if (!isHost) return;
                                soundEngine.play('select');
                                clientRef.current?.updateSettings({
                                  selectedTowerId: tower.id,
                                });
                              }}
                              className={`group flex flex-col items-center border-2 p-2 text-center transition-colors disabled:cursor-default ${
                                isSelected
                                  ? 'border-[#F0C66A] bg-[#222F54] text-[#FFFDF7] shadow-[0_0_0_1px_#080B16]'
                                  : isHost
                                    ? 'border-[#394D70] bg-[#121931] text-[#C4D0E5] hover:border-[#77D8D5] cursor-pointer'
                                    : 'border-[#273554] bg-[#10162B] text-[#8E9DB8] opacity-75'
                              }`}
                            >
                              <div className="relative flex h-20 w-full items-end justify-center overflow-hidden border border-[#243252] bg-[#0B1022]">
                                <img
                                  src={tower.thumbnailUrl}
                                  alt=""
                                  aria-hidden="true"
                                  className="pixel-art h-full w-auto object-contain object-bottom"
                                />
                              </div>
                              <span className="mt-1.5 font-pixel-title text-[9px] leading-tight tracking-wide text-current">
                                {tower.name}
                              </span>
                              <span className="mt-0.5 font-pixel-hud text-xs leading-none text-[#77D8D5]">
                                {tower.originLabel}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                ) : roomState.mode === 'capitan-otaku' ? (
                  <div
                    data-testid="online-lobby-capitan-otaku-info"
                    className="mt-4 space-y-3 rounded border border-[#5A6C8F]/60 bg-[#1A2236]/80 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-pixel-hud text-lg text-[#F0C66A] uppercase">
                        Capitán Otaku
                      </span>
                      <span className="font-pixel-hud text-xs tracking-wider text-[#9EB2D4] uppercase">
                        {isHost ? 'ANFITRIÓN' : 'BLOQUEADO'}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      {([
                        { id: 'rounds', label: 'Por rondas' },
                        { id: 'points', label: 'Por puntos' },
                      ] as const).map((option) => {
                        const activeMode = roomState.captainWinMode ?? 'rounds';
                        const selected = activeMode === option.id;
                        return (
                          <button
                            key={option.id}
                            type="button"
                            data-testid={`online-lobby-captain-mode-${option.id}-btn`}
                            disabled={!isHost}
                            aria-pressed={selected}
                            onClick={() => {
                              soundEngine.play('select');
                              clientRef.current?.updateSettings({
                                captainWinMode: option.id,
                              });
                            }}
                            className={`rpg-btn min-h-[40px] px-3 py-1.5 font-pixel-body text-sm font-bold disabled:opacity-75 ${
                              selected ? 'rpg-btn-gold' : 'rpg-btn-slate opacity-75'
                            }`}
                          >
                            {option.label}
                          </button>
                        );
                      })}
                    </div>
                    {(roomState.captainWinMode ?? 'rounds') === 'rounds' ? (
                      <div>
                        <span className="block font-pixel-hud text-base text-[#D8CCB6] uppercase">
                          RONDAS ({roomState.captainRounds ?? 7})
                        </span>
                        <div className="mt-1.5 grid grid-cols-6 gap-1.5">
                          {([5, 6, 7, 8, 9, 10] as const).map((rounds) => {
                            const selected = (roomState.captainRounds ?? 7) === rounds;
                            return (
                              <button
                                key={rounds}
                                type="button"
                                data-testid={`online-lobby-captain-rounds-${rounds}-btn`}
                                disabled={!isHost}
                                aria-pressed={selected}
                                onClick={() => {
                                  soundEngine.play('select');
                                  clientRef.current?.updateSettings({
                                    captainWinMode: 'rounds',
                                    captainRounds: rounds,
                                  });
                                }}
                                className={`rpg-btn min-h-[40px] px-1 py-1.5 font-pixel-body text-sm font-bold disabled:opacity-75 ${
                                  selected ? 'rpg-btn-gold' : 'rpg-btn-slate opacity-75'
                                }`}
                              >
                                {rounds}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ) : (
                      <div>
                        <span className="block font-pixel-hud text-base text-[#D8CCB6] uppercase">
                          META ({roomState.captainTargetScore ?? 20} pts)
                        </span>
                        <div className="mt-1.5 grid grid-cols-4 gap-2">
                          {([15, 20, 25, 30] as const).map((target) => {
                            const selected = (roomState.captainTargetScore ?? 20) === target;
                            return (
                              <button
                                key={target}
                                type="button"
                                data-testid={`online-lobby-captain-target-${target}-btn`}
                                disabled={!isHost}
                                aria-pressed={selected}
                                onClick={() => {
                                  soundEngine.play('select');
                                  clientRef.current?.updateSettings({
                                    captainWinMode: 'points',
                                    captainTargetScore: target,
                                  });
                                }}
                                className={`rpg-btn min-h-[40px] px-1 py-1.5 font-pixel-body text-sm font-bold disabled:opacity-75 ${
                                  selected ? 'rpg-btn-gold' : 'rpg-btn-slate opacity-75'
                                }`}
                              >
                                {target}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    <div>
                      <span className="block font-pixel-hud text-base text-[#D8CCB6] uppercase">
                        TIEMPO POR TURNO ({roomState.captainTurnSeconds ?? 15}s)
                      </span>
                      <div className="mt-1.5 grid grid-cols-4 gap-2">
                        {([15, 20, 25, 30] as const).map((seconds) => {
                          const selected = (roomState.captainTurnSeconds ?? 15) === seconds;
                          return (
                            <button
                              key={seconds}
                              type="button"
                              data-testid={`online-lobby-captain-turn-${seconds}-btn`}
                              disabled={!isHost}
                              aria-pressed={selected}
                              onClick={() => {
                                soundEngine.play('select');
                                clientRef.current?.updateSettings({
                                  captainTurnSeconds: seconds,
                                });
                              }}
                              className={`rpg-btn min-h-[40px] px-1 py-1.5 font-pixel-body text-sm font-bold disabled:opacity-75 ${
                                selected ? 'rpg-btn-gold' : 'rpg-btn-slate opacity-75'
                              }`}
                            >
                              {seconds}s
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <p className="text-center font-pixel-body text-xs text-[#D8CCB6]">
                      2–4 jugadores ·{' '}
                      {(roomState.captainWinMode ?? 'rounds') === 'points'
                        ? `Meta ${roomState.captainTargetScore ?? 20} pts`
                        : `${roomState.captainRounds ?? 7} rondas`}{' '}
                      · {roomState.captainTurnSeconds ?? 15}s por turno
                    </p>
                  </div>
                ) : (
                  <div className="mt-4 space-y-4">
                    <div>
                      <span className="block font-pixel-hud text-lg text-[#D8CCB6] uppercase">
                        VIDAS INICIALES ({roomState.initialLives})
                      </span>
                      <div className="mt-1.5 flex items-center gap-2">
                        {[1, 2, 3, 4, 5].map((lives) => (
                          <button
                            key={lives}
                            type="button"
                            disabled={!isHost}
                            aria-pressed={roomState.initialLives === lives}
                            onClick={() =>
                              clientRef.current?.updateSettings({
                                initialLives: lives,
                              })
                            }
                            className={`rpg-btn min-h-[44px] flex-1 py-2 font-pixel-hud text-xl disabled:opacity-75 ${
                              roomState.initialLives === lives
                                ? 'rpg-btn-gold'
                                : 'rpg-btn-slate'
                            }`}
                          >
                            {lives}
                          </button>
                        ))}
                      </div>
                    </div>

                    {roulettePoolSelector}
                  </div>
                )}
              </div>

              {/* Start Match CTA */}
              <div className="mt-6 border-t-2 border-[#394D70] pt-4">
                {isHost ? (
                  <button
                    type="button"
                    data-testid="online-start-match-btn"
                    disabled={!canStart}
                    onClick={() => {
                      soundEngine.play('select');
                      clientRef.current?.startMatch();
                    }}
                    className="rpg-btn rpg-btn-gold min-h-[56px] w-full px-4 py-2.5 font-pixel-title text-xs sm:text-sm tracking-wider disabled:opacity-55"
                  >
                    <PixelIcon name="play" size={18} tone="dark" />
                    {canStart
                      ? 'INICIAR PARTIDA ONLINE'
                      : 'ESPERANDO AL MENOS 2 JUGADORES...'}
                  </button>
                ) : (
                  <div className="rpg-inset px-4 py-3 text-center font-pixel-body text-sm text-[#D8CCB6]">
                    Esperando a que el anfitrión inicie la partida...
                  </div>
                )}
              </div>
            </section>
          </div>
          <OnlineRoomChat
            variant="lobby"
            messages={chatMessages}
            localPlayerId={credentials.playerId}
            onSendMessage={(text) => clientRef.current?.sendChatMessage(text)}
          />
        </main>
      </div>
    );
  }

  const headerChatSlot = (
    <OnlineChatHeaderButton
      isOpen={inGameChatOpen}
      unreadCount={inGameChatUnread}
      onClick={handleToggleInGameChat}
    />
  );

  const renderWithInGameChat = (node: React.ReactNode, hasHeaderChat = true) => (
    <>
      {node}
      <OnlineRoomChat
        variant="ingame"
        messages={chatMessages}
        localPlayerId={credentials.playerId}
        onSendMessage={(text) => clientRef.current?.sendChatMessage(text)}
        externalOpen={inGameChatOpen}
        onExternalClose={() => setInGameChatOpen(false)}
        hideFloatingToggle={hasHeaderChat}
      />
    </>
  );

  /* ==========================================================================
     VIEW 3: SYNCHRONIZED ONLINE ROULETTE REVEAL
     ========================================================================== */
  if (roomState.phase === 'roulette' && roomState.roulette) {
    const candidates = roomState.roulette.candidateTopicIds;
    const shownTopicId =
      candidates[Math.min(rouletteDisplayIdx, Math.max(0, candidates.length - 1))] ??
      roomState.roulette.selectedTopicId;
    const shownTopic = getTopicById(shownTopicId);
    const isLockedFinal = rouletteDisplayIdx === candidates.length - 1;

    return renderWithInGameChat(
      <div className="app-screen-shell relative w-full bg-[#101426] text-[#F2E8D5] flex flex-col">
        <PixelSceneBackdrop variant="arena" dimLevel="deep" />

        <main className="safe-top-bar safe-bottom-bar relative z-10 mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center px-4 py-8 text-center">
          <div className="rpg-panel-gold w-full p-6 sm:p-9">
            <p className="inline-flex items-center gap-2 font-pixel-hud text-xl tracking-[0.16em] text-[#F0C66A] uppercase">
              <PixelIcon name="roulette" size={20} className="animate-px-float" />
              RULETA SINCRONIZADA · SALA {roomState.code}
            </p>

            {roomState.roulette.notice && (
              <div className="rpg-panel-coral mt-4 px-4 py-2.5 font-pixel-body text-sm sm:text-base font-bold text-[#F2ACA6]">
                {roomState.roulette.notice}
              </div>
            )}

            <div
              className={`rpg-inset mx-auto mt-6 flex max-w-md flex-col items-center px-6 py-7 ${
                isLockedFinal ? 'border-[#F0C66A]' : 'border-[#39B9D0]'
              }`}
            >
              <div className="rpg-inset flex h-20 w-20 items-center justify-center">
                <TopicPixelIcon topicId={shownTopicId} size={52} />
              </div>

              <h1 className="mt-4 font-pixel-title text-lg sm:text-2xl leading-snug text-[#FFFDF7] px-text-shadow-lg">
                {(shownTopic?.name ?? roomState.roulette.selectedTopicName).toUpperCase()}
              </h1>
              <p className="mt-2 font-pixel-body text-sm text-[#D8CCB6]">
                {isLockedFinal
                  ? '¡TEMÁTICA ELEGIDA! PREPARANDO TORRE...'
                  : 'Girando para todos los jugadores...'}
              </p>
              <p role="status" aria-live="polite" className="sr-only">
                {isLockedFinal
                  ? `Temática elegida: ${shownTopic?.name ?? roomState.roulette.selectedTopicName}. Preparando torre.`
                  : ''}
              </p>
            </div>

            {roomState.mode === 'versus' ? (
              <p className="mt-5 font-pixel-hud text-2xl text-[#77D8D5]">
                RONDA SIMULTÁNEA · TODOS INICIAN EN PISO 1
              </p>
            ) : roomState.mode === 'tower-rush' ? (
              <p className="mt-5 font-pixel-hud text-2xl text-[#F0C66A]">
                TOWER RUSH ({roomState.towerFloors ?? 7} PISOS) · TODOS INICIAN EN PISO 1
              </p>
            ) : (
              activePlayer && (
                <p className="mt-5 font-pixel-hud text-2xl text-[#77D8D5]">
                  ABRE EL PISO 1: {activePlayer.name.toUpperCase()}
                </p>
              )
            )}
          </div>
        </main>
      </div>,
      false
    );
  }

  /* ==========================================================================
     VIEW 3.35: TOWER RUSH PREPARING / ENGINE VIEWS
     ========================================================================== */
  if (roomState.phase === 'preparing') {
    return (
      <div className="app-screen-shell relative flex min-h-screen w-full flex-col items-center justify-center bg-[#101426] px-4 py-8 text-[#F2E8D5]">
        <PixelSceneBackdrop variant="arena" dimLevel="deep" />
        <div
          data-testid="tower-rush-preparing-view"
          className="rpg-panel-gold relative z-10 max-w-md p-6 text-center"
        >
          <PixelIcon name="hourglass" size={28} className="mx-auto animate-px-float" />
          <h1 className="mt-3 font-pixel-title text-base text-[#F0C66A] px-text-shadow">
            PREPARANDO TOWER RUSH
          </h1>
          <p className="mt-2 font-pixel-body text-sm text-[#D8CCB6]">
            Validando secuencia de {roomState.towerFloors ?? 7} pisos...
          </p>
        </div>
      </div>
    );
  }

  if (roomState.mode === 'capitan-otaku' && roomState.captainOtaku) {
    const coState = roomState.captainOtaku;
    if (roomState.phase === 'intro' && coState.phase === 'waiting') {
      const introDeckPositions =
        roomState.players.length <= 1
          ? [50]
          : roomState.players.length === 2
            ? [34, 66]
            : roomState.players.length === 3
              ? [30, 50, 70]
              : [28, 42, 58, 72];
      return (
        <TowerCinematicIntro
          topicId="capitan-otaku"
          mode="classic"
          modeLabel="Capitán Otaku"
          source="manual"
          customDisplayTitle="CAPITÁN OTAKU"
          customFooterLabel={
            (roomState.captainWinMode ?? 'rounds') === 'points'
              ? `Meta ${roomState.captainTargetScore ?? 20} pts · 20s primer turno`
              : `Ronda 1/${roomState.captainRounds ?? 7} · 20s primer turno`
          }
          customExitVariant="sea-breeze"
          customAccentHex="#77D8D5"
          customIdentity={{
            seedId: 'capitan-otaku-mode',
            metaLabel:
              (roomState.captainWinMode ?? 'rounds') === 'points'
                ? `Modo Online · Meta ${roomState.captainTargetScore ?? 20} pts`
                : `Modo Online · ${roomState.captainRounds ?? 7} rondas`,
            kicker: 'TRAVESÍA EN ALTA MAR',
            title: 'CAPITÁN OTAKU',
            subtitle: 'APUESTAS ANIME EN ALTA MAR',
            emblem: null,
            heroVisual: (
              <div
                data-testid="captain-intro-ship-emblem"
                className="relative flex h-24 w-48 flex-col items-center justify-end overflow-hidden border-2 border-[#080B16] bg-[#1C3A68] shadow-[0_4px_0_#080B16] sm:h-28 sm:w-56"
              >
                <div className="absolute inset-x-0 top-0 h-1/2 bg-[#112242]" />
                <div className="absolute inset-x-0 bottom-0 h-[18%] bg-[#102340]" />
                <div className="relative z-[1] h-full w-full scale-[1.18] translate-y-1">
                  <PixelShipSprite />
                </div>
                <div className="absolute right-2 top-1.5 z-[2]">
                  <PixelCaptainHatSvg className="h-[18px] w-[36px] sm:h-[20px] sm:w-[40px]" />
                </div>
              </div>
            ),
            palette: {
              borderActive: '#F0C66A',
              borderCompleted: '#77D8D5',
              accentHighlight: '#F0C66A',
              accentText: '#77D8D5',
              roofShadow: '#080B16',
              roofMain: '#1C3A68',
              roofHi: '#5685A6',
              chamberCompletedBg: '#102340',
              chamberActiveBg: '#112242',
            },
            weatherColors: ['#77D8D5', '#FCE6A6'],
          }}
          customStage={
            <div className="pointer-events-none absolute inset-0 overflow-hidden bg-[#102340]">
              <div className="absolute inset-x-0 top-0 h-1/2 bg-[#112242]" />
              <div className="absolute inset-x-0 bottom-0 h-1/3 bg-[#102340]" />
              <div className="absolute bottom-6 left-1/2 aspect-[16/9] w-[112vw] -translate-x-1/2 overflow-hidden md:bottom-0 md:h-[max(100dvh,calc(100vw*9/16))] md:w-[max(100vw,calc(100dvh*16/9))] md:aspect-auto">
                <div className="absolute inset-0 z-0"><PixelSkyLayer /></div>
                <div className="absolute inset-0 z-[1]"><PixelHorizonLayer /></div>
                <div className="absolute inset-0 z-[2]"><PixelOceanBackLayer /></div>
                <div className="captain-pixel-bob absolute inset-0 z-[3] origin-[50%_82%]">
                  <PixelShipSprite />
                  {roomState.players.map((p, idx) => (
                    <div
                      key={p.id}
                      style={{ left: `${introDeckPositions[idx] ?? 50}%`, bottom: '32.2%' }}
                      className="absolute flex -translate-x-1/2 flex-col items-center"
                    >
                      <div className="hidden items-end justify-center leading-none sm:flex">
                        <AvatarSprite avatarId={p.avatarId} animation="idle" size={84} />
                      </div>
                      <div className="flex items-end justify-center leading-none sm:hidden">
                        <AvatarSprite avatarId={p.avatarId} animation="idle" size={44} />
                      </div>
                      <div className="-mt-1.5 h-1.5 w-8 bg-[#080B16]/55 sm:-mt-2 sm:w-14" />
                    </div>
                  ))}
                </div>
                <div className="absolute inset-0 z-[4]">
                  <PixelOceanWavesLayer />
                </div>
              </div>
            </div>
          }
          participants={roomState.players.map((p) => ({
            id: p.id,
            name: p.name,
            avatarId: p.avatarId,
            floor: 1,
          }))}
          syncEndsAtMs={roomState.introEndsAt}
          clockOffsetMs={clockOffsetMs}
          onComplete={() => {}}
        />
      );
    }
    if (coState.phase === 'podium' || coState.phase === 'closed') {
      return renderWithInGameChat(
        <CapitanOtakuPodiumView
          roomCode={roomState.code}
          state={coState}
          localPlayerId={credentials.playerId}
          isHost={roomState.hostPlayerId === credentials.playerId}
          isReconnecting={isReconnecting}
          errorBanner={errorBanner}
          soundEnabled={soundEnabled}
          onToggleSound={onToggleSound}
          onOpenSettings={onOpenSettings}
          onReturnToLobby={() => clientRef.current?.returnToLobby()}
          onLeaveRoom={handleLeaveAndExit}
          headerChatSlot={headerChatSlot}
        />
      );
    }
    return renderWithInGameChat(
      <CapitanOtakuArenaView
        roomCode={roomState.code}
        state={coState}
        localPlayerId={credentials.playerId}
        clockOffsetMs={clockOffsetMs}
        isReconnecting={isReconnecting}
        feedback={captainFeedback}
        soundEnabled={soundEnabled}
        onToggleSound={onToggleSound}
        onSendAction={(turnSeq, action) =>
          clientRef.current?.sendCaptainAction(turnSeq, action)
        }
        onContinue={(roundNumber) =>
          clientRef.current?.sendCaptainContinue(roundNumber)
        }
        onSync={() => clientRef.current?.syncCaptainState()}
        onLeaveRoom={handleLeaveAndExit}
        headerChatSlot={
          <OnlineChatHeaderButton
            isOpen={inGameChatOpen}
            unreadCount={inGameChatUnread}
            onClick={handleToggleInGameChat}
            sizeClass="h-8 w-8"
          />
        }
      />
    );
  }

  if (roomState.mode === 'tower-rush' && roomState.towerRush) {
    const rushState = roomState.towerRush;
    const rushTopic =
      getTopicById(
        roomState.currentTopicId ?? roomState.selectedTopicId ?? ''
      ) ?? ALL_TOPICS[0];

    if (rushState.matchPhase === 'intro') {
      return (
        <VersusIntroStage
          topic={rushTopic}
          towerId={roomState.selectedTowerId}
          players={rushState.players}
          localPlayerId={credentials.playerId}
          introEndsAt={rushState.introEndsAt ?? roomState.introEndsAt}
          clockOffsetMs={clockOffsetMs}
          isReconnecting={isReconnecting}
        />
      );
    }

    if (rushState.matchPhase === 'playing') {
      return renderWithInGameChat(
        <TowerRushArenaView
          topicId={rushTopic.id}
          towerId={roomState.selectedTowerId}
          topicName={rushTopic.name}
          roomCode={roomState.code}
          towerRush={rushState}
          localPlayerId={credentials.playerId}
          clockOffsetMs={clockOffsetMs}
          privateFeedback={towerRushPrivateFeedback}
          errorBanner={errorBanner}
          isReconnecting={isReconnecting}
          soundEnabled={soundEnabled}
          onToggleSound={onToggleSound}
          onOpenSettings={onOpenSettings}
          onSubmitAnswer={handleSubmitTowerRushAnswer}
          onLeaveRoom={handleLeaveAndExit}
          headerChatSlot={headerChatSlot}
        />
      );
    }

    if (rushState.matchPhase === 'podium') {
      return renderWithInGameChat(
        <TowerRushPodiumView
          topicId={rushTopic.id}
          towerId={roomState.selectedTowerId}
          topicName={rushTopic.name}
          roomCode={roomState.code}
          towerRush={rushState}
          localPlayerId={credentials.playerId}
          errorBanner={errorBanner}
          isReconnecting={isReconnecting}
          soundEnabled={soundEnabled}
          onToggleSound={onToggleSound}
          onOpenSettings={onOpenSettings}
          onReturnToLobby={() => clientRef.current?.returnToLobby()}
          onLeaveRoom={handleLeaveAndExit}
          headerChatSlot={headerChatSlot}
        />
      );
    }

    if (rushState.matchPhase === 'closed') {
      return (
        <div className="app-screen-shell relative flex min-h-screen w-full flex-col items-center justify-center bg-[#101426] px-4 py-8 text-[#F2E8D5]">
          <PixelSceneBackdrop variant="select" dimLevel="medium" />
          <div className="rpg-panel relative z-10 max-w-md p-6 text-center">
            <h1 className="font-pixel-title text-base text-[#F0C66A] px-text-shadow">
              SALA CERRADA
            </h1>
            <p className="mt-3 font-pixel-body text-sm text-[#D8CCB6]">
              La partida de Tower Rush en la sala {roomState.code} ha finalizado.
            </p>
            <button
              type="button"
              onClick={handleLeaveAndExit}
              className="rpg-btn rpg-btn-gold mt-5 min-h-[44px] px-5 py-2.5 font-pixel-title text-xs"
            >
              Volver
            </button>
          </div>
        </div>
      );
    }
  }

  /* ==========================================================================
     VIEW 3.4: NEW VERSUS ONLINE (2–4 SIMULTANEOUS PLAYERS)
     ========================================================================== */
  if (roomState.mode === 'versus' && roomState.versus) {
    const versusState = roomState.versus;
    const versusTopic =
      getTopicById(
        roomState.currentTopicId ?? roomState.selectedTopicId ?? ''
      ) ?? ALL_TOPICS[0];

    if (versusState.matchPhase === 'intro') {
      return (
        <VersusIntroStage
          topic={versusTopic}
          towerId={roomState.selectedTowerId}
          players={versusState.players}
          localPlayerId={credentials.playerId}
          introEndsAt={versusState.introEndsAt ?? roomState.introEndsAt}
          clockOffsetMs={clockOffsetMs}
          isReconnecting={isReconnecting}
        />
      );
    }

    if (
      versusState.matchPhase === 'round_open' ||
      versusState.matchPhase === 'round_reveal' ||
      versusState.matchPhase === 'sudden_death'
    ) {
      return renderWithInGameChat(
        <VersusArenaView
          topicId={versusTopic.id}
          towerId={roomState.selectedTowerId}
          topicName={versusTopic.name}
          roomCode={roomState.code}
          versus={versusState}
          localPlayerId={credentials.playerId}
          clockOffsetMs={clockOffsetMs}
          privateFeedback={versusPrivateFeedback}
          errorBanner={errorBanner}
          isReconnecting={isReconnecting}
          soundEnabled={soundEnabled}
          onToggleSound={onToggleSound}
          onOpenSettings={onOpenSettings}
          onSubmitAnswer={handleSubmitVersusAnswer}
          onForfeit={() => clientRef.current?.forfeitTurn()}
          onSpectateLeave={handleSpectateLeave}
          onLeaveRoom={handleLeaveAndExit}
          headerChatSlot={headerChatSlot}
        />
      );
    }

    if (versusState.matchPhase === 'podium') {
      return renderWithInGameChat(
        <VersusPodiumView
          topicId={versusTopic.id}
          towerId={roomState.selectedTowerId}
          topicName={versusTopic.name}
          roomCode={roomState.code}
          versus={versusState}
          localPlayerId={credentials.playerId}
          decisiveValidAnswers={
            roomState.result?.decisiveValidAnswers ??
            versusState.reveal?.validReferenceAnswers ??
            []
          }
          lostRounds={roomState.result?.versusLostRounds ?? []}
          clockOffsetMs={clockOffsetMs}
          errorBanner={errorBanner}
          isReconnecting={isReconnecting}
          soundEnabled={soundEnabled}
          onToggleSound={onToggleSound}
          onOpenSettings={onOpenSettings}
          onVoteRematch={handleVoteVersusRematch}
          onReturnToLobby={() => clientRef.current?.returnToLobby()}
          onLeaveRoom={handleLeaveAndExit}
          headerChatSlot={headerChatSlot}
        />
      );
    }

    if (versusState.matchPhase === 'closed') {
      return (
        <div className="app-screen-shell relative flex min-h-screen w-full flex-col items-center justify-center bg-[#101426] px-4 py-8 text-[#F2E8D5]">
          <PixelSceneBackdrop variant="select" dimLevel="medium" />
          <div className="rpg-panel relative z-10 max-w-md p-6 text-center">
            <h1 className="font-pixel-title text-base text-[#F0C66A] px-text-shadow">
              SALA CERRADA
            </h1>
            <p className="mt-3 font-pixel-body text-sm text-[#D8CCB6]">
              La partida de Versus Online en la sala {roomState.code} ha finalizado.
            </p>
            <button
              type="button"
              onClick={handleLeaveAndExit}
              className="rpg-btn rpg-btn-gold mt-5 min-h-[44px] px-5 py-2.5 font-pixel-title text-xs"
            >
              VOLVER AL MENÚ
            </button>
          </div>
        </div>
      );
    }
  }

  /* ==========================================================================
     VIEW 3.5: SYNCHRONIZED 3-SECOND TOPIC INTRO COVER
     ========================================================================== */
  if (roomState.phase === 'intro') {
    const introTopic =
      getTopicById(
        roomState.currentTopicId ?? roomState.selectedTopicId ?? ''
      ) ?? ALL_TOPICS[0];
    const introModeLabel =
      roomState.mode === 'versus'
        ? 'Duelo Versus Online'
        : `Supervivencia Online · Ronda ${roomState.roundNumber}`;

    return (
      <TopicIntroCover
        topic={introTopic}
        modeLabel={introModeLabel}
        source={roomState.introSource ?? 'manual'}
        participants={roomState.players.map((p) => ({
          id: p.id,
          name: p.name,
          avatarId: p.avatarId ?? 'classic_climber',
          floor: 1,
          isLocal: p.id === credentials.playerId,
          accentHex: SURVIVAL_SEAT_META[p.slot]?.borderHex,
        }))}
        starterNote={
          activePlayer ? `Abre el piso 1: ${activePlayer.name}` : undefined
        }
        endsAtMs={roomState.introEndsAt}
        clockOffsetMs={clockOffsetMs}
      />
    );
  }

  /* ==========================================================================
     VIEW 4: LIVE RESULTS & 1-CLICK REMATCH IN THE SAME ROOM
     ========================================================================== */
  if (roomState.phase === 'finished' && roomState.result) {
    const res = roomState.result;
    const iAmWinner = res.winnerPlayerId === credentials.playerId;
    const reachedSummit = completedInTower >= 7;

    return renderWithInGameChat(
      <div className="app-screen-shell relative w-full bg-[#101426] text-[#F2E8D5] flex flex-col">
        <PixelSceneBackdrop variant="arena" dimLevel="medium" />

        <header className="safe-top-bar relative z-10 border-b-4 border-[#080B16] bg-[#151B32]/95 px-4 py-3 sm:px-8">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
            <span className="font-pixel-hud text-xl text-[#F0C66A]">
              SALA {roomState.code} · RESULTADO FINAL
            </span>
            <div className="flex items-center gap-2.5">
              {headerChatSlot}
              <button
                type="button"
                onClick={onToggleSound}
                aria-label={soundEnabled ? 'Silenciar sonido' : 'Activar sonido'}
                className="rpg-btn rpg-btn-slate h-11 w-11 p-0"
              >
                <PixelIcon name={soundEnabled ? 'soundOn' : 'soundOff'} size={18} />
              </button>
              <button
                type="button"
                onClick={onOpenSettings}
                aria-label="Abrir configuración"
                className="rpg-btn rpg-btn-slate h-11 w-11 p-0"
              >
                <PixelIcon name="gear" size={18} />
              </button>
              <button
                type="button"
                onClick={handleLeaveAndExit}
                className="rpg-btn rpg-btn-slate min-h-[44px] px-4 py-2 font-pixel-body text-sm font-bold"
              >
                <PixelIcon name="home" size={16} />
                SALIR
              </button>
            </div>
          </div>
        </header>

        <main className="safe-bottom-bar relative z-10 mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-8 sm:py-8">
          <section className="rpg-panel-gold grid grid-cols-1 gap-6 p-6 sm:p-8 lg:grid-cols-[minmax(0,1.25fr)_240px] lg:items-center">
            <div>
              <p className="inline-flex items-center gap-2 font-pixel-hud text-xl tracking-[0.14em] text-[#F0C66A] uppercase">
                <PixelIcon name="crown" size={20} />
                {roomState.mode === 'versus'
                  ? 'VICTORIA EN DUELO ONLINE'
                  : 'ÚLTIMO SOBREVIVIENTE'}
              </p>

              <h1 className="mt-2 font-pixel-title text-2xl sm:text-3xl leading-[1.35] text-[#FFFDF7] px-text-shadow-lg">
                ¡{res.winnerName.toUpperCase()} GANA!
              </h1>

              <p className="mt-2 font-pixel-body text-sm sm:text-base text-[#D8CCB6]">
                {iAmWinner
                  ? '¡Conquistaste la sala online! Puedes iniciar una revancha inmediata sin crear un link nuevo.'
                  : `Torre decisiva: ${res.decisiveTopicName} (Piso ${res.decisiveFloor}).`}
              </p>

              {/* Podium / Duel Standings */}
              <div className="mt-5 space-y-2.5">
                {res.podium.map((player, rankIdx) => {
                  const seat = SURVIVAL_SEAT_META[player.slot];
                  return (
                    <div
                      key={player.id}
                      className={`flex items-center justify-between gap-3 border-2 px-4 py-2.5 ${
                        rankIdx === 0
                          ? 'border-[#F0C66A] bg-[#262A4A]'
                          : 'border-[#394D70] bg-[#151B32]'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="font-pixel-hud text-2xl leading-none text-[#F0C66A]">
                          #{rankIdx + 1}
                        </span>
                        <PixelIcon name={seat.iconName} size={18} />
                        <span className="truncate font-pixel-body text-base font-bold text-[#FFFDF7]">
                          {player.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-4 shrink-0 font-pixel-hud text-xl leading-none">
                        <span className="text-[#77D8D5]">
                          {player.floorsCleared} PISOS
                        </span>
                        <span className="text-[#F0C66A]">{player.score} PTS</span>
                        <span className="text-[#C4D0E5]">{player.wins} V</span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Decisive Floor Escape Answers */}
              {res.decisivePrompt && (
                <div className="rpg-inset mt-5 px-4 py-3">
                  <p className="font-pixel-hud text-lg text-[#F0C66A] uppercase">
                    PISO DECISIVO {res.decisiveFloor} · {res.decisiveTopicName}
                  </p>
                  <p className="mt-1 font-pixel-body text-sm sm:text-base font-bold text-[#FFFDF7]">
                    {res.decisivePrompt}
                  </p>
                  {res.decisiveValidAnswers.length > 0 && (
                    <p className="mt-1.5 font-pixel-body text-xs sm:text-sm text-[#7FB5A4]">
                      Salidas válidas:{' '}
                      <strong>{res.decisiveValidAnswers.join(' · ')}</strong>
                    </p>
                  )}
                </div>
              )}

              {/* Actions */}
              <div className="mt-6 flex flex-wrap items-center gap-3">
                {isHost ? (
                  <>
                    <button
                      type="button"
                      data-testid="online-rematch-btn"
                      onClick={() => {
                        soundEngine.play('select');
                        clientRef.current?.rematch();
                      }}
                      className="rpg-btn rpg-btn-gold min-h-[48px] px-5 py-2 font-pixel-title text-xs tracking-wider"
                    >
                      <PixelIcon name="restart" size={16} tone="dark" />
                      REVANCHA EN ESTA SALA
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.play('select');
                        clientRef.current?.returnToLobby();
                      }}
                      className="rpg-btn rpg-btn-slate min-h-[48px] px-4 py-2 font-pixel-body text-sm font-bold"
                    >
                      VOLVER AL LOBBY
                    </button>
                  </>
                ) : (
                  <div className="rpg-inset px-4 py-2.5 font-pixel-body text-sm text-[#D8CCB6]">
                    Esperando a que el anfitrión inicie la revancha o vuelva al lobby...
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-center">
              <div className="w-full max-w-[264px]">
                <TowerScene
                  topicId={res.decisiveTopicId}
                  towerId={roomState.selectedTowerId}
                  mode="infinite"
                  participants={res.podium.map((p) => {
                    const seat = SURVIVAL_SEAT_META[p.slot];
                    const won = p.id === res.winnerPlayerId;
                    return {
                      id: p.id,
                      name: p.name,
                      avatarId:
                        roomState.players.find((rp) => rp.id === p.id)
                          ?.avatarId ?? 'classic_climber',
                      floor: Math.max(
                        1,
                        won ? res.decisiveFloor : Math.max(1, res.decisiveFloor - 1)
                      ),
                      eliminated: !won,
                      animationOverride: won ? 'victory' : 'defeat',
                      accentHex: seat.borderHex,
                    };
                  })}
                  focusFloor={Math.max(1, res.decisiveFloor)}
                  cameraMode="zoom"
                  layout="embedded"
                  showBackdrop
                  testId="online-results-tower-scene"
                  className="min-h-[360px] border-2 border-[#080B16]"
                />
              </div>
            </div>
          </section>
        </main>
      </div>
    );
  }

  /* ==========================================================================
     VIEW 5: LIVE SYNCHRONIZED ONLINE ARENA (VERSUS & SUPERVIVENCIA)
     ========================================================================== */
  const activePanelClass =
    roomState.mode === 'versus'
      ? activePlayer?.team === 'red'
        ? 'rpg-panel-red'
        : 'rpg-panel-blue'
      : activeSeatMeta.panelClass;

  const activeBarBg =
    roomState.mode === 'versus'
      ? activePlayer?.team === 'red'
        ? 'bg-[#D87872]'
        : 'bg-[#39B9D0]'
      : activeSeatMeta.barBgClass;

  return renderWithInGameChat(
    <div className="app-screen-shell relative w-full bg-[#101426] text-[#F2E8D5] flex flex-col">
      <PixelSceneBackdrop variant="arena" dimLevel="deep" />

      {/* Top Online Arena HUD Bar */}
      <header className="safe-top-bar relative z-10 border-b-4 border-[#080B16] bg-[#151B32]/95 px-3.5 py-2 sm:px-8 sm:py-2.5">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2.5 sm:gap-3">
          <div className="min-w-0 flex items-center gap-2 sm:gap-2.5">
            {roomState.currentTopicId && (
              <div className="rpg-inset hidden sm:flex h-10 w-10 shrink-0 items-center justify-center">
                <TopicPixelIcon topicId={roomState.currentTopicId} size={24} />
              </div>
            )}
            <span className="rpg-inset px-2 py-0.5 font-pixel-hud text-base leading-none text-[#F0C66A] shrink-0">
              {roomState.code}
            </span>
            <span className="font-pixel-body text-sm sm:text-lg font-bold text-[#F2E8D5] truncate px-text-shadow">
              {roomState.currentTopicName ?? 'Torre Online'}
            </span>
            <span aria-hidden="true" className="text-[#8993A8]">
              ·
            </span>
            <span className="font-pixel-hud text-xl sm:text-2xl leading-none text-[#77D8D5] whitespace-nowrap">
              PISO {roomState.activeFloorNumber}
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleCopyInviteLink}
              title="Copiar link de la sala"
              className="rpg-btn rpg-btn-slate hidden sm:inline-flex min-h-[44px] px-3.5 py-2 font-pixel-body text-xs font-bold"
            >
              <PixelIcon
                name={copiedTarget === 'link' ? 'check' : 'send'}
                size={14}
              />
              {copiedTarget === 'link' ? 'COPIADO' : 'LINK'}
            </button>

            {headerChatSlot}

            <button
              type="button"
              onClick={onToggleSound}
              aria-label={soundEnabled ? 'Silenciar sonido' : 'Activar sonido'}
              className="rpg-btn rpg-btn-slate h-11 w-11 p-0"
            >
              <PixelIcon name={soundEnabled ? 'soundOn' : 'soundOff'} size={18} />
            </button>

            <button
              type="button"
              onClick={handleLeaveAndExit}
              aria-label="Salir de la sala"
              title="Salir de la sala"
              className="rpg-btn rpg-btn-slate ml-0.5 min-h-[44px] px-3.5 py-2 font-pixel-body text-xs font-bold"
            >
              SALIR
            </button>
          </div>
        </div>

        {/* Live Players Roster Strip */}
        <div
          className={`mx-auto mt-2 grid max-w-6xl gap-1.5 sm:gap-2 ${
            roomState.players.length === 2
              ? 'grid-cols-2'
              : roomState.players.length === 3
                ? 'grid-cols-2 sm:grid-cols-3'
                : 'grid-cols-2 lg:grid-cols-4'
          }`}
        >
          {roomState.players.map((p) => {
            const seat = SURVIVAL_SEAT_META[p.slot];
            const isCurrent = p.id === roomState.activePlayerId && !p.eliminated;
            const isMe = p.id === credentials.playerId;

            return (
              <div
                key={p.id}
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
                    name={
                      p.eliminated
                        ? 'skull'
                        : roomState.mode === 'versus'
                          ? p.team === 'red'
                            ? 'flame'
                            : 'shield'
                          : seat.iconName
                    }
                    size={16}
                  />
                  <span
                    className={`truncate font-pixel-body text-sm font-bold ${
                      p.eliminated
                        ? 'text-[#8993A8] line-through'
                        : 'text-[#F2E8D5]'
                    }`}
                  >
                    {p.name}
                    {isMe ? ' (Tú)' : ''}
                  </span>
                </div>

                {roomState.mode === 'versus' ? (
                  <span className="font-pixel-hud text-lg leading-none text-[#F0C66A] shrink-0">
                    {p.floorsCleared}P · {p.score}
                  </span>
                ) : p.eliminated ? (
                  <span className="font-pixel-hud text-sm leading-none text-[#D87872] uppercase shrink-0">
                    ELIM.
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

      {/* Main Synchronized Arena */}
      <main className="keyboard-safe-main landscape-compact-main relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col justify-start lg:justify-center px-3.5 py-3 sm:px-8 sm:py-6">
        <p role="status" aria-live="polite" className="sr-only">
          {copiedTarget === 'link'
            ? 'Enlace de invitación copiado.'
            : roomState.currentQuestion
              ? isMyTurn
                ? `Es tu turno, piso ${roomState.activeFloorNumber}.`
                : `Turno de ${activePlayer?.name ?? 'rival'}, piso ${roomState.activeFloorNumber}.`
              : ''}
        </p>

        {isReconnecting && (
          <div
            role="status"
            aria-live="polite"
            className="rpg-panel-gold mb-4 flex items-center gap-3 px-4 py-2.5 font-pixel-body text-sm font-bold text-[#FCE6A6]"
          >
            <PixelIcon name="hourglass" size={18} className="animate-px-float" />
            <span>Reconectando a la sala en tiempo real...</span>
          </div>
        )}

        <div className="flex flex-col gap-3 sm:gap-5 lg:grid lg:grid-cols-[minmax(0,1.42fr)_230px_minmax(240px,0.75fr)] lg:items-center lg:gap-7">
          {/* Mobile Compact Horizontal Themed Tower (mounted only below lg breakpoint) */}
          {!isDesktopLg && (
            <div className="lg:hidden">
              <TowerVisual
                tiers={towerTiers}
                variant="horizontal"
                gameMode={
                  roomState.mode === 'tower-rush' || roomState.mode === 'capitan-otaku'
                    ? 'versus'
                    : roomState.mode
                }
                topicId={roomState.currentTopicId ?? undefined}
                activeTeam={activePlayer?.team}
                activePlayerColor={activeSeatMeta.borderHex}
                isUrgent={isUrgent}
                totalCompletedCount={completedInTower}
                ascendingLevel={roomState.ascendingLevel}
              />
            </div>
          )}

          {/* LEFT PROTAGONIST STAGE */}
          <section
            aria-label="Pregunta y turno online"
            className={`flex flex-col p-3.5 sm:p-6 lg:p-7 ${activePanelClass}`}
          >
            {/* Active Player + Isolated 30s Server-Synced Timer */}
            <OnlineCountdownDisplay
              phase={roomState.phase}
              turnEndsAt={roomState.turnEndsAt}
              pausedRemainingMs={roomState.pausedRemainingMs}
              isValidating={roomState.isValidating}
              ascendingLevel={roomState.ascendingLevel}
              activeFloorNumber={roomState.activeFloorNumber}
              activePlayerId={roomState.activePlayerId}
              clockOffsetMs={clockOffsetMs}
              activeTextAccent={activeTextAccent}
              activeBarBg={activeBarBg}
              onUrgentChange={setIsTimerUrgent}
              headerLeft={onlineCountdownHeaderLeft}
            />

            {/* Question Box */}
            {roomState.currentQuestion && (
              <div className="rpg-inset landscape-compact-question mt-3 mb-3.5 sm:mt-5 sm:mb-5 min-h-[76px] sm:min-h-[112px] lg:min-h-[128px] flex items-center px-3.5 py-3 sm:px-5 sm:py-5">
                <h1
                  data-testid="online-question-prompt"
                  className="font-pixel-body text-[18px] sm:text-[24px] lg:text-[26px] font-bold leading-[1.35] sm:leading-[1.42] text-[#FFFDF7]"
                >
                  {roomState.currentQuestion.prompt}
                </h1>
              </div>
            )}

            {/* Active Player Input OR Live Rival Spectator Banner */}
            {isMyTurn ? (
              <form
                ref={formRef}
                onSubmit={handleSubmitAnswer}
                className={`keyboard-scroll-target ${isFormShaking ? 'animate-shake' : ''}`.trim()}
              >
                <label htmlFor="online-answer-input" className="sr-only">
                  Escribe tu respuesta para el piso {roomState.activeFloorNumber}
                </label>
                <div className="flex flex-col gap-2.5 sm:gap-3 sm:flex-row">
                  <input
                    ref={inputRef}
                    id="online-answer-input"
                    data-testid="online-answer-input"
                    type="text"
                    enterKeyHint="send"
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    disabled={
                      roomState.isValidating || roomState.ascendingLevel !== null
                    }
                    aria-invalid={
                      roomState.feedback?.type === 'invalid' ||
                      roomState.feedback?.type === 'duplicate' ||
                      roomState.feedback?.type === 'error'
                        ? true
                        : undefined
                    }
                    aria-describedby="online-feedback-banner"
                    value={answerInput}
                    onFocus={ensureFormVisible}
                    onChange={(e) => setAnswerInput(e.target.value)}
                    placeholder="Escribe tu respuesta..."
                    className={`rpg-input min-h-[50px] sm:min-h-[54px] flex-1 px-3.5 sm:px-4 py-2.5 sm:py-3 text-base sm:text-xl font-semibold disabled:opacity-60 ${
                      roomState.feedback?.type === 'accepted'
                        ? 'rpg-input-accepted'
                        : roomState.feedback?.type === 'invalid' ||
                            roomState.feedback?.type === 'duplicate' ||
                            roomState.feedback?.type === 'error'
                          ? 'rpg-input-error'
                          : ''
                    }`}
                  />

                  <button
                    type="submit"
                    data-testid="online-answer-submit-btn"
                    disabled={
                      roomState.isValidating ||
                      roomState.ascendingLevel !== null ||
                      answerInput.trim().length === 0
                    }
                    className="rpg-btn rpg-btn-gold min-h-[48px] sm:min-h-[52px] px-5 py-2.5 sm:py-3 font-pixel-title text-xs sm:text-sm tracking-wider shrink-0 disabled:opacity-60"
                  >
                    {roomState.isValidating ? (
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
                    data-testid="online-forfeit-btn"
                    disabled={
                      roomState.isValidating || roomState.ascendingLevel !== null
                    }
                    onClick={() => setConfirmSurvivalSurrenderOpen(true)}
                    className="px-1 py-0.5 font-pixel-title text-[11px] uppercase tracking-wider text-[#F2ACA6] transition-colors hover:text-[#FF7A7A] disabled:opacity-40"
                  >
                    Rendirse
                  </button>
                </div>
              </form>
            ) : (
              <div className="rpg-inset flex items-center justify-between gap-3 px-4 py-3.5 sm:px-5 sm:py-4">
                <div className="flex items-center gap-3">
                  <PixelIcon
                    name="hourglass"
                    size={22}
                    className="animate-px-float"
                  />
                  <span className="font-pixel-body text-sm sm:text-base font-bold text-[#F2E8D5]">
                    {roomState.isValidating
                      ? `Validando la respuesta de ${activePlayer?.name ?? 'tu rival'}...`
                      : `Esperando la respuesta de ${activePlayer?.name ?? 'tu rival'}...`}
                  </span>
                </div>
                {myPlayer?.eliminated && (
                  <span className="font-pixel-hud text-lg text-[#D87872]">
                    ESPECTADOR
                  </span>
                )}
              </div>
            )}

            {/* Shared Live Feedback Banner */}
            <div
              id="online-feedback-banner"
              aria-live="polite"
              className="mt-3 sm:mt-4 min-h-[44px] sm:min-h-[48px] flex items-center"
            >
              {roomState.feedback?.type === 'accepted' && (
                <div className="rpg-panel-green flex w-full items-center justify-between gap-3 px-4 py-2.5 text-sm sm:text-base">
                  <span className="flex items-center gap-2.5 font-bold text-[#F2E8D5]">
                    <PixelIcon name="check" size={18} />
                    {roomState.feedback.message}
                  </span>
                  {roomState.feedback.points && (
                    <span className="flex items-center gap-1 font-pixel-hud text-2xl leading-none text-[#F0C66A] whitespace-nowrap">
                      <PixelIcon name="arrowUp" size={16} />+
                      {roomState.feedback.points} PTS
                    </span>
                  )}
                </div>
              )}

              {roomState.feedback?.type === 'invalid' && (
                <div className="rpg-panel-coral flex w-full items-center gap-2.5 px-4 py-2.5 font-pixel-body text-sm sm:text-base font-medium text-[#F2ACA6]">
                  <PixelIcon name="cross" size={18} />
                  <span>{roomState.feedback.message}</span>
                </div>
              )}

              {roomState.feedback?.type === 'duplicate' && (
                <div className="rpg-panel-gold flex w-full items-center gap-2.5 px-4 py-2.5 font-pixel-body text-sm sm:text-base font-medium text-[#FCE6A6]">
                  <PixelIcon name="alert" size={18} />
                  <span>{roomState.feedback.message}</span>
                </div>
              )}

              {(roomState.feedback?.type === 'life-lost' ||
                roomState.feedback?.type === 'timeout' ||
                roomState.feedback?.type === 'forfeit') && (
                <div className="rpg-panel-coral flex w-full items-center gap-2.5 px-4 py-2.5 font-pixel-body text-sm sm:text-base font-bold text-[#F2ACA6]">
                  <PixelIcon name="clock" size={18} />
                  <span>{roomState.feedback.message}</span>
                </div>
              )}

              {roomState.feedback?.type === 'error' && (
                <div className="rpg-panel-gold flex w-full items-center gap-2.5 px-4 py-2.5 font-pixel-body text-sm sm:text-base font-medium text-[#FCE6A6]">
                  <PixelIcon name="alert" size={18} />
                  <span>{roomState.feedback.message}</span>
                </div>
              )}

              {roomState.feedback?.type === 'info' && (
                <p className="font-pixel-body text-sm text-[#C4D0E5]">
                  {roomState.feedback.message}
                </p>
              )}
            </div>
          </section>

          {/* CENTER VERTICAL 16-BIT THEMED TOWER (mounted only at lg+) */}
          {isDesktopLg && (
            <div className="hidden lg:flex lg:justify-center">
              <TowerVisual
                tiers={towerTiers}
                variant="vertical"
                gameMode={
                  roomState.mode === 'tower-rush' || roomState.mode === 'capitan-otaku'
                    ? 'versus'
                    : roomState.mode
                }
                topicId={roomState.currentTopicId ?? undefined}
                activeTeam={activePlayer?.team}
                activePlayerColor={activeSeatMeta.borderHex}
                isUrgent={isUrgent}
                totalCompletedCount={completedInTower}
                ascendingLevel={roomState.ascendingLevel}
              />
            </div>
          )}

          {/* RIGHT SHARED SEALED ANSWERS LEDGER */}
          <aside
            aria-label="Respuestas selladas en la sala"
            className="rpg-panel-dark flex flex-col p-4 sm:p-5 lg:max-h-[500px]"
          >
            <div className="flex items-center justify-between gap-2 border-b-2 border-[#394D70] pb-2.5">
              <span className="inline-flex items-center gap-2 font-pixel-title text-xs text-[#F0C66A] px-text-shadow">
                <PixelIcon name="lock" size={14} />
                SELLADAS
              </span>
              <span className="font-pixel-hud text-xl leading-none text-[#77D8D5]">
                {roomState.usedAnswers.length} BLOQ.
              </span>
            </div>

            {roomState.usedAnswers.length === 0 ? (
              <p className="mt-4 font-pixel-body text-sm leading-relaxed text-[#C4D0E5]">
                Ninguna respuesta sellada aún. Cada acierto queda bloqueado para todos los jugadores en esta torre.
              </p>
            ) : (
              <ul className="mt-3 space-y-2 overflow-y-auto pr-1 max-h-[360px]">
                {displayedUsedAnswers.map((item) => {
                  const seat = SURVIVAL_SEAT_META[item.playerSlot];
                  return (
                    <li
                      key={`${item.level}-${item.canonicalName}`}
                      className="rpg-inset flex items-center justify-between gap-2 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <span className="block truncate font-pixel-body text-sm font-bold text-[#FFFDF7]">
                          {item.canonicalName}
                        </span>
                        <span className={`font-pixel-body text-xs ${seat.textAccentClass}`}>
                          {item.playerName}
                        </span>
                      </div>
                      <span className="font-pixel-hud text-lg leading-none text-[#F0C66A] shrink-0">
                        P{item.level}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </aside>
        </div>
      </main>

      {confirmSurvivalSurrenderOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirmar rendición"
          data-testid="online-forfeit-confirm-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#080B16]/80 px-4"
        >
          <div className="rpg-panel max-w-md border-[#E15759] bg-[#151B32] p-5 text-center">
            <h2 className="font-pixel-title text-sm text-[#F2ACA6]">
              ¿SEGURO QUE QUIERES RENDIRTE?
            </h2>
            <p className="mt-2.5 font-pixel-body text-sm text-[#D8CCB6]">
              Si te rindes en este turno, perderás una vida en la torre actual.
            </p>
            <div className="mt-4 flex justify-center gap-3">
              <button
                type="button"
                data-testid="online-forfeit-cancel-btn"
                onClick={() => setConfirmSurvivalSurrenderOpen(false)}
                className="rpg-btn rpg-btn-slate px-4 py-2 font-pixel-title text-xs"
              >
                CANCELAR
              </button>
              <button
                type="button"
                data-testid="online-forfeit-confirm-btn"
                onClick={() => {
                  setConfirmSurvivalSurrenderOpen(false);
                  clientRef.current?.forfeitTurn();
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
