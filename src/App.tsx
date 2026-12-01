import { useCallback, useEffect, useState } from 'react';
import { GamePlayScreen } from './components/GamePlayScreen';
import {
  HowToPlayModal,
  SettingsModal,
  StatsModal,
} from './components/Modals';
import { ModeSelector } from './components/ModeSelector';
import { OnlineRoomScreen } from './components/OnlineRoomScreen';
import { ResultsScreen } from './components/ResultsScreen';
import { SurvivalPlayScreen } from './components/SurvivalPlayScreen';
import { SurvivalResultsScreen } from './components/SurvivalResultsScreen';
import { SurvivalSetupScreen } from './components/SurvivalSetupScreen';
import { TitleScreen } from './components/TitleScreen';
import { TopicRouletteScreen } from './components/TopicRouletteScreen';
import { TopicSelector } from './components/TopicSelector';
import { VersusPlayScreen } from './components/VersusPlayScreen';
import { VersusResultsScreen } from './components/VersusResultsScreen';
import { VersusSetupScreen } from './components/VersusSetupScreen';
import { musicManager } from './audio/music-manager';
import { getTopicById } from './game/catalog';
import type { OnlineRoomMode } from './game/roomTypes';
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

type ActiveModal = 'none' | 'stats' | 'how-to-play' | 'settings';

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

export default function App() {
  const [settings, setSettings] = useState<GameSettings>(() => loadSettings());
  const [stats, setStats] = useState<PlayerStats>(() => loadPlayerStats());
  const [versusSession, setVersusSession] = useState<VersusSessionState>(() =>
    loadVersusSession()
  );
  const [survivalConfig, setSurvivalConfig] = useState<SurvivalConfig>(() =>
    loadSurvivalConfig()
  );

  const [onlineRoomCode, setOnlineRoomCode] = useState<string>(() =>
    readRoomCodeFromLocation()
  );
  const [onlineRoomMode, setOnlineRoomMode] =
    useState<OnlineRoomMode>('versus');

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

  // Mirror game state to document.body.dataset.state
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
    } else {
      bodyState = 'title';
    }
    document.body.dataset.state = bodyState;
  }, [screen, isPaused]);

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

  const handleSelectMode = useCallback((mode: GameMode) => {
    soundEngine.play('select');
    setGameMode(mode);
    if (mode === 'versus') {
      setScreen('versus-setup');
    } else if (mode === 'survival') {
      setScreen('survival-setup');
    } else {
      setScreen('select-topic');
    }
  }, []);

  const handleOpenOnlineRoom = useCallback(
    (mode: OnlineRoomMode = 'versus', code = '') => {
      soundEngine.play('select');
      setOnlineRoomMode(mode);
      setOnlineRoomCode(code);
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
    const sanitized = saveSurvivalConfig(survivalConfig);
    setSurvivalConfig(sanitized);
    setRunKey((k) => k + 1);
    setIsPaused(false);
    setScreen('survival-playing');
  }, [survivalConfig]);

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
      setSelectedTopic(topic);
      setRunKey((k) => k + 1);
      setIsPaused(false);
      setScreen('playing');
    },
    [gameMode, launchVersusDuel]
  );

  const handleStartVersusFromRoulette = useCallback(
    (topic: TopicDefinition) => {
      soundEngine.play('select');
      launchVersusDuel(topic, 'roulette', false);
    },
    [launchVersusDuel]
  );

  const handleGameFinish = useCallback((summary: GameSummary) => {
    const previousStats = loadPlayerStats();
    const isNewInfiniteRecord =
      summary.gameMode === 'infinite' &&
      summary.maxLevelReached > 0 &&
      summary.maxLevelReached > previousStats.infiniteBestFloor;

    const finalSummary: GameSummary = {
      ...summary,
      isNewInfiniteRecord,
    };

    const updatedStats = saveGameSummary(finalSummary);
    setStats(updatedStats);
    setLastSummary(finalSummary);
    setIsPaused(false);
    setScreen('results');
  }, []);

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
    },
    [versusStartingTeam]
  );

  const handlePlayAgain = useCallback(() => {
    soundEngine.play('select');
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

  return (
    <div className="min-h-screen w-full bg-[#101426] text-[#F2E8D5]">
      {screen === 'title' && (
        <TitleScreen
          onPlay={() => {
            soundEngine.play('select');
            setScreen('select-mode');
          }}
          onOpenOnlineRoom={() => handleOpenOnlineRoom('versus')}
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

      {screen === 'select-mode' && (
        <ModeSelector
          stats={stats}
          versusSession={versusSession}
          survivalConfig={survivalConfig}
          onSelectMode={handleSelectMode}
          onOpenOnlineRoom={(mode) => handleOpenOnlineRoom(mode ?? 'versus')}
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
          onOpenOnlineVersus={() => handleOpenOnlineRoom('versus')}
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

      {screen === 'playing' && (
        <GamePlayScreen
          gameMode={gameMode}
          topic={selectedTopic}
          settings={settings}
          infiniteBestFloor={stats.infiniteBestFloor}
          runKey={runKey}
          soundEnabled={headerAudioActive}
          onToggleSound={handleToggleSound}
          onFinish={handleGameFinish}
          onExitToMenu={() => {
            setIsPaused(false);
            setScreen('title');
          }}
          onRestartRun={handlePlayAgain}
          onPauseStateChange={setIsPaused}
        />
      )}

      {screen === 'versus-playing' && (
        <VersusPlayScreen
          topic={selectedTopic}
          topicSource={versusTopicSource}
          redName={redDisplayName}
          blueName={blueDisplayName}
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

      {screen === 'results' && lastSummary && (
        <ResultsScreen
          summary={lastSummary}
          infiniteBestFloor={stats.infiniteBestFloor}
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
          onUpdateConfig={handleUpdateSurvivalConfig}
          onStartMatch={handleStartSurvivalMatch}
          onOpenOnlineSurvival={() => handleOpenOnlineRoom('survival')}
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

      {screen === 'survival-results' && lastSurvivalSummary && (
        <SurvivalResultsScreen
          summary={lastSurvivalSummary}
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

      {screen === 'online-room' && (
        <OnlineRoomScreen
          initialMode={onlineRoomMode}
          initialRoomCode={onlineRoomCode}
          soundEnabled={headerAudioActive}
          onToggleSound={handleToggleSound}
          onOpenSettings={() => {
            soundEngine.play('select');
            setActiveModal('settings');
          }}
          onExit={() => {
            soundEngine.play('select');
            setOnlineRoomCode('');
            setScreen('title');
          }}
        />
      )}

      {activeModal === 'stats' && (
        <StatsModal stats={stats} onClose={() => setActiveModal('none')} />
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

      <div
        aria-label={`Versión del juego ${APP_VERSION}`}
        className="pointer-events-none fixed bottom-2 right-2.5 z-40 select-none font-pixel-arcade text-[9px] tracking-[0.12em] text-[#A6B4CC]/70 drop-shadow-[0_1px_2px_rgba(8,11,22,0.9)]"
      >
        v{APP_VERSION}
      </div>
    </div>
  );
}

