import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig } from 'motion/react';
import {
  AVATAR_CATALOG,
  DEFAULT_AVATAR_ID,
  isValidAvatarId,
} from './game/avatarCatalog';
import {
  ScreenTransition,
  type ScreenTransitionDirection,
} from './components/ui/ScreenTransition';
import {
  LazyRouteBoundary,
  ModalLoadingFallback,
  ScreenLoadingFallback,
} from './components/ScreenLoadingFallback';
import { TitleScreen } from './components/TitleScreen';
import { WelcomeScreen } from './components/WelcomeScreen';
import { ModeTutorialOverlay } from './components/ModeTutorialOverlay';
import { useModeTutorial } from './hooks/useModeTutorial';

const ModeSelector = lazy(() =>
  import('./components/ModeSelector').then((m) => ({ default: m.ModeSelector }))
);
const AvatarStoreScreen = lazy(() =>
  import('./components/AvatarStoreScreen').then((m) => ({
    default: m.AvatarStoreScreen,
  }))
);
const ProgressionScreen = lazy(() =>
  import('./components/ProgressionScreen').then((m) => ({
    default: m.ProgressionScreen,
  }))
);
const TopicSelector = lazy(() =>
  import('./components/TopicSelector').then((m) => ({ default: m.TopicSelector }))
);
const TopicRouletteScreen = lazy(() =>
  import('./components/TopicRouletteScreen').then((m) => ({
    default: m.TopicRouletteScreen,
  }))
);
const VersusSetupScreen = lazy(() =>
  import('./components/VersusSetupScreen').then((m) => ({
    default: m.VersusSetupScreen,
  }))
);
const SurvivalSetupScreen = lazy(() =>
  import('./components/SurvivalSetupScreen').then((m) => ({
    default: m.SurvivalSetupScreen,
  }))
);
const GamePlayScreen = lazy(() =>
  import('./components/GamePlayScreen').then((m) => ({
    default: m.GamePlayScreen,
  }))
);
const VersusPlayScreen = lazy(() =>
  import('./components/VersusPlayScreen').then((m) => ({
    default: m.VersusPlayScreen,
  }))
);
const SurvivalPlayScreen = lazy(() =>
  import('./components/SurvivalPlayScreen').then((m) => ({
    default: m.SurvivalPlayScreen,
  }))
);
const OnlineRoomScreen = lazy(() =>
  import('./components/OnlineRoomScreen').then((m) => ({
    default: m.OnlineRoomScreen,
  }))
);
const DailyChallengeScreen = lazy(() =>
  import('./components/DailyChallengeScreen').then((m) => ({
    default: m.DailyChallengeScreen,
  }))
);
const ResultsScreen = lazy(() =>
  import('./components/ResultsScreen').then((m) => ({
    default: m.ResultsScreen,
  }))
);
const VersusResultsScreen = lazy(() =>
  import('./components/VersusResultsScreen').then((m) => ({
    default: m.VersusResultsScreen,
  }))
);
const SurvivalResultsScreen = lazy(() =>
  import('./components/SurvivalResultsScreen').then((m) => ({
    default: m.SurvivalResultsScreen,
  }))
);
const StatsModal = lazy(() =>
  import('./components/Modals').then((m) => ({ default: m.StatsModal }))
);
const HowToPlayModal = lazy(() =>
  import('./components/Modals').then((m) => ({ default: m.HowToPlayModal }))
);
const SettingsModal = lazy(() =>
  import('./components/Modals').then((m) => ({ default: m.SettingsModal }))
);
const LuffyPilotTowerDemo = lazy(() =>
  import('./components/LuffyPilotTowerDemo').then((m) => ({
    default: m.LuffyPilotTowerDemo,
  }))
);
const DevAvatarPreviewModal = lazy(() =>
  import('./components/DevAvatarPreviewModal').then((m) => ({
    default: m.DevAvatarPreviewModal,
  }))
);
const DevStageLabModal = lazy(() =>
  import('./components/DevStageLabModal').then((m) => ({
    default: m.DevStageLabModal,
  }))
);
import { resolveDistinctOwnedAvatars } from './components/OwnedAvatarQuickPicker';
import { musicManager } from './audio/music-manager';
import { getTopicById } from './game/catalog';
import type { TowerWarehouseVariant } from './game/devTowerWarehouse';
import type { OnlineRoomMode, OnlineRoomState, RoomVisibility } from './game/roomTypes';
import { soundEngine } from './game/sound';
import {
  clearPlayerStats,
  loadPlayerStats,
  loadSettings,
  loadSurvivalConfig,
  loadVersusSession,
  recordVersusWin,
  resetVersusScoreboard,
  resolveStartingTeam,
  sanitizeTeamName,
  saveGameSummary,
  saveSettings,
  saveSurvivalConfig,
  saveVersusSession,
} from './game/storage';
import type {
  AppScreen,
  GameMode,
  GameSettings,
  GameSummary,
  PlayerStats,
  SurvivalConfig,
  SurvivalMatchSummary,
  TopicDefinition,
  VersusMatchSummary,
  VersusSessionState,
  VersusTeam,
  VersusTopicSource,
} from './game/types';
import { APP_VERSION } from './game/version';
import { useAvatarSelection } from './hooks/useAvatarSelection';
import {
  usePlayerEconomy,
  type UnifiedMatchRewardResult,
} from './hooks/usePlayerEconomy';
import { usePlayerProgression } from './hooks/usePlayerProgression';
import {
  fetchAuthSession,
  fetchCloudProfileStats,
  type AuthSessionState,
} from './services/persistenceApi';
import {
  buildReportFromGameSummary,
  buildReportFromVersusSummary,
  sendLocalStatsReport,
} from './services/localStatsReporter';

type ActiveModal = 'none' | 'stats' | 'how-to-play' | 'settings';

const SCREEN_NAVIGATION_DEPTH: Record<AppScreen, number> = {
  title: 0,
  'select-mode': 1,
  avatars: 1,
  progression: 1,
  'online-room': 1,
  'daily-challenge': 1,
  'versus-setup': 2,
  'survival-setup': 2,
  'select-topic': 2,
  'versus-roulette': 3,
  'solo-roulette': 3,
  playing: 4,
  'versus-playing': 4,
  'survival-playing': 4,
  results: 5,
  'versus-results': 5,
  'survival-results': 5,
};

function resolveScreenTransitionDirection(
  from: AppScreen,
  to: AppScreen
): ScreenTransitionDirection {
  const fromDepth = SCREEN_NAVIGATION_DEPTH[from] ?? 0;
  const toDepth = SCREEN_NAVIGATION_DEPTH[to] ?? 0;
  if (toDepth > fromDepth) return 'forward';
  if (toDepth < fromDepth) return 'back';
  return 'fade';
}

function readRoomCodeFromLocation(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('room') ?? '';
  const normalized = raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
  return normalized.length === 6 ? normalized : '';
}

function isLuffyPilotTowerDemoRequested(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('demo') === 'luffy-v3-1-tower';
}

export default function App() {
  const [settings, setSettings] = useState<GameSettings>(() => loadSettings());
  const [stats, setStats] = useState<PlayerStats>(() => loadPlayerStats());
  const [versusSession, setVersusSession] = useState<VersusSessionState>(() =>
    loadVersusSession()
  );
  const [survivalConfig, setSurvivalConfig] = useState<SurvivalConfig>(() =>
    loadSurvivalConfig()
  );

  const [avatarReturnScreen, setAvatarReturnScreen] =
    useState<AppScreen>('title');
  const [progressionReturnScreen, setProgressionReturnScreen] =
    useState<AppScreen>('title');

  const [onlineRoomCode, setOnlineRoomCode] = useState<string>(() =>
    readRoomCodeFromLocation()
  );
  const [onlineRoomMode, setOnlineRoomMode] =
    useState<OnlineRoomMode>('versus');
  const [onlineRoomVisibility, setOnlineRoomVisibility] =
    useState<RoomVisibility>('private');
  const [onlineSessionSeed, setOnlineSessionSeed] = useState<{
    code: string;
    playerId: string;
    playerToken: string;
    state: OnlineRoomState;
  } | null>(null);
  const [onlineReturnScreen, setOnlineReturnScreen] =
    useState<AppScreen>('title');
  const [onlineBodyState, setOnlineBodyState] = useState<
    'title' | 'playing' | 'gameover'
  >('title');

  const [gameMode, setGameMode] = useState<GameMode>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const requested = params.get('mode');
      if (requested === 'infinite') return 'infinite';
      if (requested === 'versus') return 'versus';
      if (requested === 'survival') return 'survival';
    }
    return 'classic';
  });

  const [screen, setScreen] = useState<AppScreen>(() => {
    if (typeof window !== 'undefined') {
      if (readRoomCodeFromLocation()) {
        return 'online-room';
      }
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1') {
        if (params.get('mode') === 'versus') return 'versus-playing';
        if (params.get('mode') === 'survival') return 'survival-playing';
        return 'playing';
      }
    }
    return 'title';
  });

  const [selectedTopic, setSelectedTopic] = useState<TopicDefinition>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const requestedTopic = params.get('topic');
      if (requestedTopic) {
        const found = getTopicById(requestedTopic);
        if (found) return found;
      }
    }
    return getTopicById('naruto')!;
  });

  const [runKey, setRunKey] = useState(1);
  const screenTrackRef = useRef<{
    current: AppScreen;
    direction: ScreenTransitionDirection;
  }>({
    current: screen,
    direction: 'fade',
  });
  if (screenTrackRef.current.current !== screen) {
    screenTrackRef.current = {
      current: screen,
      direction: resolveScreenTransitionDirection(
        screenTrackRef.current.current,
        screen
      ),
    };
  }
  const screenDirection = screenTrackRef.current.direction;
  const isLiveMatchOrOnlineScreen =
    screen === 'playing' ||
    screen === 'versus-playing' ||
    screen === 'survival-playing' ||
    screen === 'online-room' ||
    screen === 'daily-challenge';
  const screenTransitionKey = screen;
  const [isPaused, setIsPaused] = useState(false);
  const [lastSummary, setLastSummary] = useState<GameSummary | null>(null);
  const [versusTopicSource, setVersusTopicSource] =
    useState<VersusTopicSource>('manual');
  const [versusStartingTeam, setVersusStartingTeam] =
    useState<VersusTeam>('red');
  const [lastVersusSummary, setLastVersusSummary] =
    useState<VersusMatchSummary | null>(null);
  const [lastSurvivalSummary, setLastSurvivalSummary] =
    useState<SurvivalMatchSummary | null>(null);
  const [activeModal, setActiveModal] = useState<ActiveModal>('none');
  const [devPreviewOpen, setDevPreviewOpen] = useState(false);
  const [devStageLabOpen, setDevStageLabOpen] = useState(() => {
    if (!import.meta.env.DEV || typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('stage-lab') === '1';
  });
  const [devWarehouseVariant, setDevWarehouseVariant] =
    useState<TowerWarehouseVariant | null>(null);
  const [devSimultaneousAvatarIds, setDevSimultaneousAvatarIds] = useState<string[] | null>(null);
  const [devActiveAvatarId, setDevActiveAvatarId] = useState<string | null>(null);
  const [authSession, setAuthSession] = useState<AuthSessionState>({
    authenticated: false,
    mode: 'guest',
    persistenceEnabled: false,
    player: null,
  });
  const [authResolved, setAuthResolved] = useState(false);
  const [guestEntryAccepted, setGuestEntryAccepted] = useState(false);
  const [hasDirectLaunchBypass] = useState(() => {
    if (typeof window === 'undefined') return false;
    if (readRoomCodeFromLocation()) return true;
    const params = new URLSearchParams(window.location.search);
    return params.get('autostart') === '1';
  });

  const economy = usePlayerEconomy(authSession);
  const devAllAvatarIds = useMemo(
    () => (import.meta.env.DEV ? AVATAR_CATALOG.map((a) => a.id) : null),
    []
  );
  const effectiveUnlockedAvatarIds =
    devAllAvatarIds ?? economy.unlockedAvatarIds;
  const handleSelectAvatar = useCallback(
    async (avatarId: string) => {
      if (import.meta.env.DEV) {
        if (!isValidAvatarId(avatarId)) {
          return {
            ok: false as const,
            activeAvatarId: economy.activeAvatarId,
            code: 'INVALID_AVATAR',
            error: 'Avatar inválido.',
          };
        }
        if (economy.unlockedAvatarIds.includes(avatarId)) {
          setDevActiveAvatarId(null);
          return economy.selectActiveAvatar(avatarId);
        }
        // DEV-only in-memory override: never mutates guest storage, account DB, coins, or unlocks
        setDevActiveAvatarId(avatarId);
        return {
          ok: true as const,
          activeAvatarId: avatarId,
        };
      }
      return economy.selectActiveAvatar(avatarId);
    },
    [economy]
  );
  const progression = usePlayerProgression(authSession, {
    onEconomyChanged: () => {
      void economy.refreshEconomy();
    },
    unlockedAvatarsCount: economy.unlockedAvatarIds.length,
  });
  const { activeAvatarId } = useAvatarSelection({
    activeAvatarId:
      import.meta.env.DEV && devActiveAvatarId && isValidAvatarId(devActiveAvatarId)
        ? devActiveAvatarId
        : economy.activeAvatarId,
    unlockedAvatarIds: effectiveUnlockedAvatarIds,
    onSelectAvatar: handleSelectAvatar,
  });

  const [matchRewardState, setMatchRewardState] = useState<{
    status: 'idle' | 'pending' | 'resolved';
    matchKey: string | null;
    result: UnifiedMatchRewardResult | null;
  }>({
    status: 'idle',
    matchKey: null,
    result: null,
  });
  const activeMatchRewardKeyRef = useRef<string | null>(null);

  const [accountInfiniteBestFloor, setAccountInfiniteBestFloor] = useState(0);

  const authEconomyKey =
    authSession.authenticated && authSession.player?.id
      ? `account:${authSession.player.id}`
      : 'guest';

  // Clear pending/resolved match reward banner & sync account Infinite record on session change
  useEffect(() => {
    activeMatchRewardKeyRef.current = null;
    setMatchRewardState({
      status: 'idle',
      matchKey: null,
      result: null,
    });
    setAccountInfiniteBestFloor(0);

    if (!authSession.authenticated || !authSession.player?.id) {
      return;
    }

    let cancelled = false;
    void fetchCloudProfileStats().then((res) => {
      if (!cancelled && res.ok && res.data) {
        setAccountInfiniteBestFloor(res.data.stats.infiniteBestFloor ?? 0);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [authEconomyKey, authSession.authenticated, authSession.player?.id]);

  // Resolve authenticated account session on boot before deciding welcome vs direct game entry
  useEffect(() => {
    let active = true;
    void fetchAuthSession()
      .then((session) => {
        if (!active) return;
        setAuthSession(session);
        setAuthResolved(true);
      })
      .catch(() => {
        if (!active) return;
        setAuthResolved(true);
      });
    return () => {
      active = false;
    };
  }, []);

  // Initialize autoplay unlock listeners and SFX -> music ducking hook once
  useEffect(() => {
    musicManager.initAutoplayUnlock();
    soundEngine.setOnPlayHook((durationMs, depth) => {
      musicManager.duckForSfx(durationMs, depth);
    });
    return () => {
      soundEngine.setOnPlayHook(null);
    };
  }, []);

  // Keep sound effects and THE TOWER THEME in sync with persisted settings
  useEffect(() => {
    soundEngine.setEnabled(settings.soundEnabled && !settings.masterMuted);
    musicManager.applySettings(settings);
    saveSettings(settings);
  }, [settings]);

  // Gently attenuate music volume while the active match is paused
  useEffect(() => {
    musicManager.setPaused(isPaused);
  }, [isPaused]);

  // Reset vertical scroll position to top when navigating between screens (UX-01)
  useEffect(() => {
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    }
  }, [screen]);

  // Mirror game state to document.body.dataset.state (UX-11: includes online-room phases)
  useEffect(() => {
    let bodyState: string = 'title';
    if (
      screen === 'playing' ||
      screen === 'versus-playing' ||
      screen === 'survival-playing'
    ) {
      bodyState = isPaused ? 'paused' : 'playing';
    } else if (
      screen === 'results' ||
      screen === 'versus-results' ||
      screen === 'survival-results'
    ) {
      bodyState = 'gameover';
    } else if (screen === 'online-room') {
      bodyState = onlineBodyState;
    } else {
      bodyState = 'title';
    }
    document.body.dataset.state = bodyState;
  }, [screen, isPaused, onlineBodyState]);

  const headerAudioActive =
    !settings.masterMuted && (settings.soundEnabled || settings.musicEnabled);

  const handleToggleSound = useCallback(() => {
    setSettings((prev) => {
      const anyActive =
        !prev.masterMuted && (prev.soundEnabled || prev.musicEnabled);
      if (anyActive) {
        return {
          ...prev,
          masterMuted: true,
        };
      }
      // Restore both channels if both had been turned off individually in Settings
      const bothOff = !prev.soundEnabled && !prev.musicEnabled;
      return {
        ...prev,
        masterMuted: false,
        soundEnabled: bothOff ? true : prev.soundEnabled,
        musicEnabled: bothOff ? true : prev.musicEnabled,
      };
    });
  }, []);

  const handleUpdateVersusSession = useCallback((next: VersusSessionState) => {
    setVersusSession(next);
    // Persist sanitized copy without breaking mid-typing empty input in controlled field
    saveVersusSession(next);
  }, []);

  const handleResetVersusScoreboard = useCallback(() => {
    soundEngine.play('select');
    setVersusSession((prev) => resetVersusScoreboard(prev));
  }, []);

  const launchVersusDuel = useCallback(
    (
      topic: TopicDefinition,
      source: VersusTopicSource,
      alternateStarter = false
    ) => {
      const sanitized = saveVersusSession(versusSession);
      setVersusSession(sanitized);
      const starter = resolveStartingTeam(
        sanitized.startingPreference,
        alternateStarter ? versusStartingTeam : sanitized.lastStarter,
        alternateStarter
      );
      setSelectedTopic(topic);
      setVersusTopicSource(source);
      setVersusStartingTeam(starter);
      setRunKey((k) => k + 1);
      setIsPaused(false);
      setScreen('versus-playing');
    },
    [versusSession, versusStartingTeam]
  );

  const modeTutorial = useModeTutorial('classic');

  const handleSelectMode = useCallback((mode: GameMode) => {
    soundEngine.play('select');
    const proceed = () => {
      setGameMode(mode);
      if (mode === 'versus') {
        setScreen('versus-setup');
      } else if (mode === 'survival') {
        setScreen('survival-setup');
      } else {
        setScreen('select-topic');
      }
    };
    modeTutorial.triggerIfUnseen(mode, proceed);
  }, [modeTutorial]);

  const handleOpenAvatars = useCallback((returnTo: AppScreen = 'title') => {
    soundEngine.play('select');
    setAvatarReturnScreen(returnTo);
    setScreen('avatars');
  }, []);

  const handleOpenProgression = useCallback((returnTo: AppScreen = 'title') => {
    soundEngine.play('select');
    setProgressionReturnScreen(returnTo);
    setScreen('progression');
  }, []);

  const handleOpenOnlineRoom = useCallback(
    (
      mode: OnlineRoomMode = 'versus',
      code = '',
      returnTo: AppScreen = 'title',
      visibility: RoomVisibility = 'private'
    ) => {
      soundEngine.play('select');
      setOnlineRoomMode(mode);
      setOnlineRoomCode(code);
      setOnlineRoomVisibility(visibility);
      setOnlineSessionSeed(null);
      setOnlineReturnScreen(returnTo);
      setOnlineBodyState('title');
      setIsPaused(false);
      setScreen('online-room');
    },
    []
  );

  const handleUpdateSurvivalConfig = useCallback((next: SurvivalConfig) => {
    setSurvivalConfig(next);
    saveSurvivalConfig(next);
  }, []);

  const handleStartSurvivalMatch = useCallback(() => {
    soundEngine.play('select');
    const resolvedAvatars = resolveDistinctOwnedAvatars(
      4,
      survivalConfig.playerAvatars,
      effectiveUnlockedAvatarIds,
      activeAvatarId
    ) as [string, string, string, string];
    const sanitized = saveSurvivalConfig({
      ...survivalConfig,
      playerAvatars: resolvedAvatars,
    });
    setSurvivalConfig(sanitized);
    setRunKey((k) => k + 1);
    setIsPaused(false);
    setScreen('survival-playing');
  }, [survivalConfig, effectiveUnlockedAvatarIds, activeAvatarId]);

  const handleSurvivalFinish = useCallback((summary: SurvivalMatchSummary) => {
    setLastSurvivalSummary(summary);
    setIsPaused(false);
    setScreen('survival-results');
  }, []);

  const handleSelectTopic = useCallback(
    (topic: TopicDefinition) => {
      soundEngine.play('select');
      if (gameMode === 'versus') {
        launchVersusDuel(topic, 'manual', false);
        return;
      }
      activeMatchRewardKeyRef.current = null;
      setMatchRewardState({
        status: 'idle',
        matchKey: null,
        result: null,
      });
      setSelectedTopic(topic);
      if (import.meta.env.DEV) {
        setDevWarehouseVariant(null);
        setDevSimultaneousAvatarIds(null);
      }
      setRunKey((k) => k + 1);
      setIsPaused(false);
      setScreen('playing');
    },
    [gameMode, launchVersusDuel]
  );

  const handleLaunchDevClassicMatch = useCallback(
    (
      variant: TowerWarehouseVariant,
      avatarId?: string,
      simultaneousAvatarIds?: string[]
    ) => {
      if (!import.meta.env.DEV) return;
      const konohaTopic = getTopicById('naruto');
      if (!konohaTopic) return;
      soundEngine.play('select');
      if (avatarId && isValidAvatarId(avatarId)) {
        void handleSelectAvatar(avatarId);
      }
      setDevWarehouseVariant(variant);
      setDevSimultaneousAvatarIds(
        simultaneousAvatarIds && simultaneousAvatarIds.length > 0
          ? simultaneousAvatarIds
          : null
      );
      setGameMode('classic');
      setSelectedTopic(konohaTopic);
      setRunKey((k) => k + 1);
      setIsPaused(false);
      setDevStageLabOpen(false);
      setScreen('playing');
    },
    [handleSelectAvatar]
  );

  const handleStartVersusFromRoulette = useCallback(
    (topic: TopicDefinition) => {
      soundEngine.play('select');
      launchVersusDuel(topic, 'roulette', false);
    },
    [launchVersusDuel]
  );

  const handleGameFinish = useCallback(
    (summary: GameSummary) => {
      if (import.meta.env.DEV && devWarehouseVariant) {
        setLastSummary({ ...summary, isNewInfiniteRecord: false });
        setIsPaused(false);
        setScreen('results');
        return;
      }

      const isAccountSession = Boolean(
        authSession.authenticated && authSession.player?.id
      );

      let finalSummary: GameSummary = {
        ...summary,
        isNewInfiniteRecord: false,
      };

      if (!isAccountSession) {
        const previousStats = loadPlayerStats();
        const isNewInfiniteRecord =
          summary.gameMode === 'infinite' &&
          summary.maxLevelReached > 0 &&
          summary.maxLevelReached > previousStats.infiniteBestFloor;
        finalSummary = {
          ...summary,
          isNewInfiniteRecord,
        };
        const updatedStats = saveGameSummary(finalSummary);
        setStats(updatedStats);
      }

      setLastSummary(finalSummary);
      setIsPaused(false);
      setScreen('results');

      sendLocalStatsReport(buildReportFromGameSummary(finalSummary));
      const ownerPrefix = isAccountSession
        ? authSession.player!.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12) ||
          'acct'
        : 'guest';
      const playedAtMs = Date.parse(finalSummary.playedAt) || Date.now();
      const idempotencyKey =
        `solo_${ownerPrefix}_${playedAtMs}_${runKey}`.slice(0, 96);

      activeMatchRewardKeyRef.current = idempotencyKey;
      progression.clearLastDelta();
      setMatchRewardState({
        status: 'pending',
        matchKey: idempotencyKey,
        result: null,
      });

      if (!isAccountSession) {
        progression.recordGuestSoloMatch(finalSummary, idempotencyKey);
      }

      void economy
        .recordSoloMatch(finalSummary, idempotencyKey)
        .then((rewardResult) => {
          if (activeMatchRewardKeyRef.current === idempotencyKey) {
            if (isAccountSession && rewardResult.ok) {
              if (finalSummary.gameMode === 'infinite') {
                setAccountInfiniteBestFloor((prev) =>
                  Math.max(prev, finalSummary.maxLevelReached)
                );
              }
              progression.notifyServerMatchRecorded(rewardResult.progressionDelta);
            }
            setMatchRewardState({
              status: 'resolved',
              matchKey: idempotencyKey,
              result: rewardResult,
            });
          }
        });
    },
    [authSession, economy, progression, runKey]
  );

  const handleVersusFinish = useCallback(
    (summary: VersusMatchSummary) => {
      soundEngine.play('victory');
      const updatedSession = recordVersusWin(
        summary.winnerTeam,
        versusStartingTeam
      );
      setVersusSession(updatedSession);
      setLastVersusSummary(summary);
      setIsPaused(false);
      setScreen('versus-results');
      sendLocalStatsReport(buildReportFromVersusSummary(summary));
    },
    [versusStartingTeam]
  );

  const handlePlayAgain = useCallback(() => {
    soundEngine.play('select');
    activeMatchRewardKeyRef.current = null;
    setMatchRewardState({
      status: 'idle',
      matchKey: null,
      result: null,
    });
    setRunKey((k) => k + 1);
    setIsPaused(false);
    setScreen('playing');
  }, []);

  const handleVersusRematch = useCallback(() => {
    soundEngine.play('select');
    launchVersusDuel(selectedTopic, versusTopicSource, true);
  }, [launchVersusDuel, selectedTopic, versusTopicSource]);

  const handleVersusRestart = useCallback(() => {
    soundEngine.play('select');
    setRunKey((k) => k + 1);
    setIsPaused(false);
    setScreen('versus-playing');
  }, []);

  const handleClearStats = useCallback(() => {
    setStats(clearPlayerStats());
  }, []);

  const redDisplayName = sanitizeTeamName(versusSession.redName, 'Equipo Rojo');
  const blueDisplayName = sanitizeTeamName(
    versusSession.blueName,
    'Equipo Azul'
  );
  const [resolvedRedAvatarId, resolvedBlueAvatarId] = resolveDistinctOwnedAvatars(
    2,
    [versusSession.redAvatarId, versusSession.blueAvatarId],
    effectiveUnlockedAvatarIds,
    activeAvatarId
  );

  if (isLuffyPilotTowerDemoRequested()) {
    return (
      <div className="app-screen-shell w-full bg-[#101426] text-[#F2E8D5]">
        <LazyRouteBoundary
          resetKey="luffy-v3-1-tower-demo"
          onFallbackToMenu={() => {
            window.location.assign(window.location.pathname);
          }}
        >
          <Suspense fallback={<ScreenLoadingFallback />}>
            <LuffyPilotTowerDemo />
          </Suspense>
        </LazyRouteBoundary>
      </div>
    );
  }

  const needsMandatoryUsernameSetup = Boolean(
    authResolved &&
      authSession.authenticated &&
      authSession.player?.needsUsernameSetup
  );

  if (!authResolved) {
    return (
      <MotionConfig reducedMotion="user">
        <div className="app-screen-shell w-full bg-[#101426] text-[#F2E8D5]">
          <WelcomeScreen
            mode="loading"
            authSession={authSession}
            onAuthenticated={(next) => {
              setAuthSession(next);
              if (next.authenticated) setGuestEntryAccepted(false);
            }}
            onUsernameConfigured={(updatedPlayer) => {
              setAuthSession((prev) => ({
                ...prev,
                player: updatedPlayer,
              }));
            }}
            onContinueAsGuest={() => setGuestEntryAccepted(true)}
          />
        </div>
      </MotionConfig>
    );
  }

  if (needsMandatoryUsernameSetup) {
    return (
      <MotionConfig reducedMotion="user">
        <div className="app-screen-shell w-full bg-[#101426] text-[#F2E8D5]">
          <WelcomeScreen
            mode="username-setup"
            authSession={authSession}
            onAuthenticated={(next) => {
              setAuthSession(next);
              if (!next.authenticated) {
                setGuestEntryAccepted(false);
              }
            }}
            onUsernameConfigured={(updatedPlayer) => {
              setAuthSession((prev) => ({
                ...prev,
                player: updatedPlayer,
              }));
            }}
            onContinueAsGuest={() => {}}
          />
        </div>
      </MotionConfig>
    );
  }

  if (
    !authSession.authenticated &&
    !guestEntryAccepted &&
    !hasDirectLaunchBypass
  ) {
    return (
      <MotionConfig reducedMotion="user">
        <div className="app-screen-shell w-full bg-[#101426] text-[#F2E8D5]">
          <WelcomeScreen
            mode="auth"
            authSession={authSession}
            onAuthenticated={(next) => {
              setAuthSession(next);
              if (next.authenticated) {
                setGuestEntryAccepted(false);
              }
            }}
            onUsernameConfigured={(updatedPlayer) => {
              setAuthSession((prev) => ({
                ...prev,
                player: updatedPlayer,
              }));
            }}
            onContinueAsGuest={() => setGuestEntryAccepted(true)}
          />
        </div>
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="app-screen-shell w-full bg-[#101426] text-[#F2E8D5]">
        {!isLiveMatchOrOnlineScreen && (
          <AnimatePresence mode="wait" initial={false} custom={screenDirection}>
            <ScreenTransition
              key={screenTransitionKey}
              direction={screenDirection}
            >
              {screen === 'title' && (
        <TitleScreen
          activeAvatarId={activeAvatarId}
          onPlay={() => {
            soundEngine.play('select');
            setScreen('select-mode');
          }}
          onOpenDailyChallenge={() => {
            soundEngine.play('select');
            setScreen('daily-challenge');
          }}
          onOpenAvatars={() => handleOpenAvatars('title')}
          onOpenProgression={() => handleOpenProgression('title')}
          claimableMissionsCount={progression.summary.claimableMissions}
          onOpenOnlineRoom={() => handleOpenOnlineRoom('versus', '', 'title')}
          onOpenStats={() => {
            soundEngine.play('select');
            setActiveModal('stats');
          }}
          onOpenHowToPlay={() => {
            soundEngine.play('select');
            setActiveModal('how-to-play');
          }}
          onOpenSettings={() => {
            soundEngine.play('select');
            setActiveModal('settings');
          }}
          soundEnabled={headerAudioActive}
          onToggleSound={handleToggleSound}
          hasModalOpen={activeModal !== 'none'}
        />
      )}

      {screen !== 'title' && (
        <LazyRouteBoundary
          resetKey={`${screen}:${runKey}:${onlineRoomCode}`}
          onFallbackToMenu={() => {
            setIsPaused(false);
            setOnlineRoomCode('');
            setOnlineReturnScreen('title');
            setOnlineBodyState('title');
            setScreen('title');
          }}
        >
          <Suspense
            fallback={
              <ScreenLoadingFallback
                label={
                  screen === 'avatars'
                    ? 'CARGANDO AVATARES...'
                    : screen === 'progression'
                      ? 'CARGANDO MISIONES Y LOGROS...'
                      : 'CARGANDO PANTALLA...'
                }
              />
            }
          >
            {screen === 'avatars' && (
              <AvatarStoreScreen
                activeAvatarId={activeAvatarId}
                onSelectAvatar={async (id) => {
                  const res = await handleSelectAvatar(id);
                  if (res.ok) {
                    soundEngine.play('select');
                  }
                  return res;
                }}
                economyMode={economy.mode}
                economyPlayerId={economy.playerId}
                balance={economy.balance}
                currencyName={economy.currencyName}
                syncStatus={economy.syncStatus}
                syncError={economy.syncError}
                syncErrorCode={economy.syncErrorCode}
                economyNotice={economy.notice}
                unlockedAvatarIds={effectiveUnlockedAvatarIds}
                transactions={economy.transactions}
                onPurchaseAvatar={async (id) => {
                  const res = await economy.purchaseAvatar(id);
                  if (res.ok) {
                    soundEngine.play('victory');
                  }
                  return res;
                }}
                onRefreshEconomy={economy.refreshEconomy}
                onLoadTransactions={economy.loadTransactions}
                onBack={() => {
                  soundEngine.play('select');
                  setScreen(avatarReturnScreen);
                }}
                onQuickPlayClassic={() => {
                  soundEngine.play('select');
                  setGameMode('classic');
                  setScreen('select-topic');
                }}
                onOpenSettings={() => {
                  soundEngine.play('select');
                  setActiveModal('settings');
                }}
                soundEnabled={headerAudioActive}
                onToggleSound={handleToggleSound}
              />
            )}

            {screen === 'progression' && (
              <ProgressionScreen
                mode={progression.mode}
                syncStatus={progression.syncStatus}
                syncError={progression.syncError}
                balance={economy.balance}
                missions={progression.missions}
                achievements={progression.achievements}
                summary={progression.summary}
                onClaimMission={progression.claimMission}
                onRefresh={() => {
                  void progression.refresh();
                }}
                onOpenAvatars={() => handleOpenAvatars('progression')}
                onBack={() => {
                  soundEngine.play('select');
                  setScreen(progressionReturnScreen);
                }}
                soundEnabled={headerAudioActive}
                onToggleSound={handleToggleSound}
                onOpenSettings={() => {
                  soundEngine.play('select');
                  setActiveModal('settings');
                }}
              />
            )}

            {screen === 'select-mode' && (
        <ModeSelector
          stats={stats}
          versusSession={versusSession}
          survivalConfig={survivalConfig}
          activeAvatarId={activeAvatarId}
          accountUsername={
            authSession.authenticated ? authSession.player?.username ?? null : null
          }
          onSelectMode={handleSelectMode}
          onOpenAvatars={() => handleOpenAvatars('select-mode')}
          onOpenOnlineRoom={(mode, roomCode, visibility) =>
            handleOpenOnlineRoom(
              mode ?? 'versus',
              roomCode ?? '',
              'select-mode',
              visibility ?? 'private'
            )
          }
          onQuickMatchJoined={(seed) => {
            soundEngine.play('select');
            setOnlineRoomMode(seed.state.mode);
            setOnlineRoomCode(seed.code);
            setOnlineRoomVisibility('public');
            setOnlineSessionSeed(seed);
            setOnlineReturnScreen('select-mode');
            setOnlineBodyState('title');
            setIsPaused(false);
            setScreen('online-room');
          }}
          onBack={() => {
            soundEngine.play('select');
            setScreen('title');
          }}
          onOpenSettings={() => {
            soundEngine.play('select');
            setActiveModal('settings');
          }}
          soundEnabled={headerAudioActive}
          onToggleSound={handleToggleSound}
        />
      )}

      {screen === 'versus-setup' && (
        <VersusSetupScreen
          session={versusSession}
          activeAvatarId={activeAvatarId}
          unlockedAvatarIds={effectiveUnlockedAvatarIds}
          onOpenAvatars={() => handleOpenAvatars('versus-setup')}
          onUpdateSession={handleUpdateVersusSession}
          onResetScoreboard={handleResetVersusScoreboard}
          onOpenRoulette={() => {
            soundEngine.play('select');
            setVersusSession((prev) => saveVersusSession(prev));
            setScreen('versus-roulette');
          }}
          onOpenManualTopics={() => {
            soundEngine.play('select');
            setVersusSession((prev) => saveVersusSession(prev));
            setGameMode('versus');
            setScreen('select-topic');
          }}
          onOpenOnlineVersus={() =>
            handleOpenOnlineRoom('versus', '', 'versus-setup')
          }
          onOpenTutorial={() => modeTutorial.openManual('versus')}
          onBack={() => {
            soundEngine.play('select');
            setScreen('select-mode');
          }}
          onOpenSettings={() => {
            soundEngine.play('select');
            setActiveModal('settings');
          }}
          soundEnabled={headerAudioActive}
          onToggleSound={handleToggleSound}
        />
      )}

      {screen === 'versus-roulette' && (
        <TopicRouletteScreen
          redName={redDisplayName}
          blueName={blueDisplayName}
          onStartDuel={handleStartVersusFromRoulette}
          onOpenManualTopics={() => {
            soundEngine.play('select');
            setGameMode('versus');
            setScreen('select-topic');
          }}
          onBack={() => {
            soundEngine.play('select');
            setScreen('versus-setup');
          }}
          onOpenSettings={() => {
            soundEngine.play('select');
            setActiveModal('settings');
          }}
          soundEnabled={headerAudioActive}
          onToggleSound={handleToggleSound}
        />
      )}

      {screen === 'solo-roulette' && (
        <TopicRouletteScreen
          mode={gameMode === 'infinite' ? 'infinite' : 'classic'}
          autoSpinOnMount
          onStartDuel={handleSelectTopic}
          onOpenManualTopics={() => {
            soundEngine.play('select');
            setScreen('select-topic');
          }}
          onBack={() => {
            soundEngine.play('select');
            setScreen('select-topic');
          }}
          onOpenSettings={() => {
            soundEngine.play('select');
            setActiveModal('settings');
          }}
          soundEnabled={headerAudioActive}
          onToggleSound={handleToggleSound}
        />
      )}

      {screen === 'select-topic' && (
        <TopicSelector
          gameMode={gameMode}
          activeAvatarId={activeAvatarId}
          unlockedAvatarIds={effectiveUnlockedAvatarIds}
          onSelectAvatar={(id) => {
            soundEngine.play('select');
            void handleSelectAvatar(id);
          }}
          onOpenAvatars={() => handleOpenAvatars('select-topic')}
          versusNames={
            gameMode === 'versus'
              ? { redName: redDisplayName, blueName: blueDisplayName }
              : undefined
          }
          onOpenRoulette={() => {
            soundEngine.play('select');
            setScreen(
              gameMode === 'versus' ? 'versus-roulette' : 'solo-roulette'
            );
          }}
          onSelectTopic={handleSelectTopic}
          onOpenTutorial={() => modeTutorial.openManual(gameMode)}
          onBack={() => {
            soundEngine.play('select');
            setScreen(gameMode === 'versus' ? 'versus-setup' : 'select-mode');
          }}
          onOpenSettings={() => {
            soundEngine.play('select');
            setActiveModal('settings');
          }}
          soundEnabled={headerAudioActive}
          onToggleSound={handleToggleSound}
        />
      )}

      {screen === 'results' && lastSummary && (
        <ResultsScreen
          summary={lastSummary}
          activeAvatarId={activeAvatarId}
          infiniteBestFloor={
            economy.mode === 'account'
              ? accountInfiniteBestFloor
              : stats.infiniteBestFloor
          }
          matchReward={matchRewardState.result}
          matchRewardPending={matchRewardState.status === 'pending'}
          economyMode={economy.mode}
          currentBalance={economy.balance}
          onOpenAvatars={() => handleOpenAvatars('results')}
          progressionDelta={progression.lastDelta}
          onOpenProgression={() => handleOpenProgression('results')}
          soundEnabled={headerAudioActive}
          onToggleSound={handleToggleSound}
          onOpenSettings={() => {
            soundEngine.play('select');
            setActiveModal('settings');
          }}
          onPlayAgain={handlePlayAgain}
          onChangeTopic={() => {
            soundEngine.play('select');
            setScreen('select-topic');
          }}
          onBackToMenu={() => {
            soundEngine.play('select');
            setScreen('title');
          }}
        />
      )}

      {screen === 'versus-results' && lastVersusSummary && (
        <VersusResultsScreen
          summary={lastVersusSummary}
          session={versusSession}
          soundEnabled={headerAudioActive}
          onToggleSound={handleToggleSound}
          onOpenSettings={() => {
            soundEngine.play('select');
            setActiveModal('settings');
          }}
          onRematch={handleVersusRematch}
          onSpinRoulette={() => {
            soundEngine.play('select');
            setScreen('versus-roulette');
          }}
          onChangeTopic={() => {
            soundEngine.play('select');
            setGameMode('versus');
            setScreen('select-topic');
          }}
          onEditTeams={() => {
            soundEngine.play('select');
            setScreen('versus-setup');
          }}
          onBackToMenu={() => {
            soundEngine.play('select');
            setScreen('title');
          }}
        />
      )}

      {screen === 'survival-setup' && (
        <SurvivalSetupScreen
          config={survivalConfig}
          activeAvatarId={activeAvatarId}
          unlockedAvatarIds={effectiveUnlockedAvatarIds}
          onOpenAvatars={() => handleOpenAvatars('survival-setup')}
          onUpdateConfig={handleUpdateSurvivalConfig}
          onStartMatch={handleStartSurvivalMatch}
          onOpenOnlineSurvival={() =>
            handleOpenOnlineRoom('survival', '', 'survival-setup')
          }
          onOpenTutorial={() => modeTutorial.openManual('survival')}
          onBack={() => {
            soundEngine.play('select');
            setScreen('select-mode');
          }}
          onOpenSettings={() => {
            soundEngine.play('select');
            setActiveModal('settings');
          }}
          soundEnabled={headerAudioActive}
          onToggleSound={handleToggleSound}
        />
      )}

      {screen === 'survival-results' && lastSurvivalSummary && (
        <SurvivalResultsScreen
          summary={lastSurvivalSummary}
          soundEnabled={headerAudioActive}
          onToggleSound={handleToggleSound}
          onOpenSettings={() => {
            soundEngine.play('select');
            setActiveModal('settings');
          }}
          onPlayAgain={handleStartSurvivalMatch}
          onEditSetup={() => {
            soundEngine.play('select');
            setScreen('survival-setup');
          }}
          onBackToMenu={() => {
            soundEngine.play('select');
            setScreen('title');
          }}
        />
      )}

          </Suspense>
        </LazyRouteBoundary>
      )}
            </ScreenTransition>
          </AnimatePresence>
        )}

        {isLiveMatchOrOnlineScreen && (
          <MotionConfig reducedMotion="never">
            <LazyRouteBoundary
              resetKey={`${screen}:${runKey}:${onlineRoomCode}`}
              onFallbackToMenu={() => {
                setIsPaused(false);
                setOnlineRoomCode('');
                setOnlineReturnScreen('title');
                setOnlineBodyState('title');
                setScreen('title');
              }}
            >
              <Suspense
                fallback={
                  <ScreenLoadingFallback
                    label={
                      screen === 'online-room'
                        ? 'CONECTANDO SALA...'
                        : 'PREPARANDO TORRE...'
                    }
                  />
                }
              >
                {screen === 'playing' && (
                  <GamePlayScreen
                    gameMode={gameMode}
                    topic={selectedTopic}
                    settings={settings}
                    activeAvatarId={activeAvatarId}
                    infiniteBestFloor={
                      economy.mode === 'account'
                        ? accountInfiniteBestFloor
                        : stats.infiniteBestFloor
                    }
                    runKey={runKey}
                    soundEnabled={headerAudioActive}
                    onToggleSound={handleToggleSound}
                    onFinish={handleGameFinish}
                    onExitToMenu={() => {
                      setIsPaused(false);
                      if (import.meta.env.DEV) {
                        setDevWarehouseVariant(null);
                        setDevSimultaneousAvatarIds(null);
                      }
                      setScreen('title');
                    }}
                    onRestartRun={handlePlayAgain}
                    onPauseStateChange={setIsPaused}
                    devClassicTowerUrlOverride={
                      import.meta.env.DEV ? (devWarehouseVariant?.towerUrl ?? null) : null
                    }
                    devUnifiedWorldCamera={
                      import.meta.env.DEV ? Boolean(devWarehouseVariant) : false
                    }
                    devSimultaneousAvatarIds={
                      import.meta.env.DEV ? devSimultaneousAvatarIds : null
                    }
                  />
                )}

                {screen === 'versus-playing' && (
                  <VersusPlayScreen
                    topic={selectedTopic}
                    topicSource={versusTopicSource}
                    redName={redDisplayName}
                    blueName={blueDisplayName}
                    redAvatarId={resolvedRedAvatarId}
                    blueAvatarId={resolvedBlueAvatarId}
                    startingTeam={versusStartingTeam}
                    settings={settings}
                    runKey={runKey}
                    soundEnabled={headerAudioActive}
                    onToggleSound={handleToggleSound}
                    onFinish={handleVersusFinish}
                    onRestartDuel={handleVersusRestart}
                    onExitToSetup={() => {
                      setIsPaused(false);
                      setScreen('versus-setup');
                    }}
                    onPauseStateChange={setIsPaused}
                  />
                )}

                {screen === 'survival-playing' && (
                  <SurvivalPlayScreen
                    config={survivalConfig}
                    settings={settings}
                    runKey={runKey}
                    soundEnabled={headerAudioActive}
                    onToggleSound={handleToggleSound}
                    onFinish={handleSurvivalFinish}
                    onRestartMatch={handleStartSurvivalMatch}
                    onExitToSetup={() => {
                      setIsPaused(false);
                      setScreen('survival-setup');
                    }}
                    onPauseStateChange={setIsPaused}
                  />
                )}

                {screen === 'online-room' && (
                  <OnlineRoomScreen
                    initialMode={onlineRoomMode}
                    initialRoomCode={onlineRoomCode}
                    initialVisibility={onlineRoomVisibility}
                    initialSessionSeed={onlineSessionSeed}
                    accountUsername={
                      authSession.authenticated
                        ? authSession.player?.username ?? null
                        : null
                    }
                    accountPlayerId={
                      authSession.authenticated
                        ? authSession.player?.id ?? null
                        : null
                    }
                    activeAvatarId={
                      import.meta.env.DEV || economy.mode === 'account'
                        ? activeAvatarId
                        : DEFAULT_AVATAR_ID
                    }
                    unlockedAvatarIds={
                      import.meta.env.DEV || economy.mode === 'account'
                        ? effectiveUnlockedAvatarIds
                        : [DEFAULT_AVATAR_ID]
                    }
                    onSelectAvatar={(id) => {
                      soundEngine.play('select');
                      void (import.meta.env.DEV
                        ? handleSelectAvatar(id)
                        : economy.selectActiveAvatar(id));
                    }}
                    onOpenAvatars={() => handleOpenAvatars('online-room')}
                    soundEnabled={headerAudioActive}
                    onToggleSound={handleToggleSound}
                    onOpenSettings={() => {
                      soundEngine.play('select');
                      setActiveModal('settings');
                    }}
                    onBodyStateChange={setOnlineBodyState}
                    onExit={() => {
                      soundEngine.play('select');
                      const target = onlineReturnScreen;
                      setOnlineRoomCode('');
                      setOnlineReturnScreen('title');
                      setOnlineBodyState('title');
                      setScreen(target);
                    }}
                  />
                )}
                {screen === 'daily-challenge' && (
                  <DailyChallengeScreen
                    activeAvatarId={activeAvatarId}
                    settings={settings}
                    soundEnabled={headerAudioActive}
                    onToggleSound={handleToggleSound}
                    playerDisplayName={
                      authSession.player?.displayName ||
                      authSession.player?.username ||
                      'Jugador'
                    }
                    authenticated={authSession.authenticated}
                    onRequestAuth={() => setActiveModal('stats')}
                    onBack={() => {
                      soundEngine.play('select');
                      setScreen('title');
                    }}
                  />
                )}
              </Suspense>
            </LazyRouteBoundary>
          </MotionConfig>
        )}

      {activeModal !== 'none' && (
        <LazyRouteBoundary
          resetKey={`modal:${activeModal}`}
          onFallbackToMenu={() => setActiveModal('none')}
        >
          <Suspense fallback={<ModalLoadingFallback />}>
            {activeModal === 'stats' && (
              <StatsModal
                stats={stats}
                authSession={authSession}
                onAuthSessionChange={(next) => {
                  setAuthSession(next);
                  if (!next.authenticated) {
                    setGuestEntryAccepted(false);
                    setActiveModal('none');
                  }
                }}
                onClose={() => setActiveModal('none')}
              />
            )}

            {activeModal === 'how-to-play' && (
              <HowToPlayModal onClose={() => setActiveModal('none')} />
            )}

            {activeModal === 'settings' && (
              <SettingsModal
                settings={settings}
                onUpdateSettings={setSettings}
                onClearStats={handleClearStats}
                onClose={() => setActiveModal('none')}
              />
            )}
          </Suspense>
        </LazyRouteBoundary>
      )}

      {import.meta.env.DEV && (
        <>
          <div className="fixed bottom-14 left-2 z-40 flex gap-1.5">
            <button
              type="button"
              data-testid="dev-open-avatar-preview-btn"
              onClick={() => setDevPreviewOpen(true)}
              className="border border-[#F0C66A]/70 bg-[#151B32]/90 px-2 py-1 font-pixel-hud text-xs text-[#F0C66A] hover:bg-[#243056] cursor-pointer"
            >
              DEV · AVATARES
            </button>
            <button
              type="button"
              data-testid="dev-open-stage-lab-btn"
              onClick={() => setDevStageLabOpen(true)}
              className="border border-[#77D8D5]/70 bg-[#151B32]/90 px-2 py-1 font-pixel-hud text-xs text-[#77D8D5] hover:bg-[#243056] cursor-pointer"
            >
              DEV · STAGE LAB
            </button>
          </div>
          {devPreviewOpen && (
            <Suspense fallback={null}>
              <DevAvatarPreviewModal onClose={() => setDevPreviewOpen(false)} />
            </Suspense>
          )}
          {devStageLabOpen && (
            <Suspense fallback={null}>
              <DevStageLabModal
                onClose={() => setDevStageLabOpen(false)}
                onLaunchRealClassicMatch={handleLaunchDevClassicMatch}
                activeVariantId={devWarehouseVariant?.id ?? null}
                activeAvatarId={activeAvatarId}
              />
            </Suspense>
          )}
        </>
      )}

      {(screen === 'select-topic' ||
        screen === 'versus-setup' ||
        screen === 'survival-setup') && (
        <button
          type="button"
          data-testid="mode-how-to-play-btn"
          onClick={() => modeTutorial.openManual(gameMode)}
          className="fixed bottom-3 right-3 z-40 rounded border border-[#5A6C8F] bg-[#161D30]/95 px-3 py-1.5 font-pixel-title text-[10px] uppercase tracking-wider text-[#E9DFC9] shadow-lg hover:brightness-110"
        >
          Cómo jugar
        </button>
      )}

      <ModeTutorialOverlay
        open={modeTutorial.open}
        tutorial={modeTutorial.tutorial}
        onComplete={modeTutorial.handleComplete}
        onSkip={modeTutorial.handleSkip}
      />

      <div
        aria-label={`Versión del juego ${APP_VERSION}`}
        className="app-version-badge pointer-events-none fixed z-40 select-none font-pixel-arcade text-[9px] tracking-[0.12em] text-[#A6B4CC]/70 drop-shadow-[0_1px_2px_rgba(8,11,22,0.9)]"
      >
        v{APP_VERSION}
      </div>
      </div>
    </MotionConfig>
  );
}

