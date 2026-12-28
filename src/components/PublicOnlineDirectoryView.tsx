import React, { useEffect, useRef, useState } from 'react';
import { getTopicById } from '../game/catalog';
import type {
  OnlineRoomMode,
  OnlineRoomState,
  PublicRoomSummaryDTO,
} from '../game/roomTypes';
import { PixelIcon, type PixelIconName } from '../pixel/PixelIcons';
import { PixelSceneBackdrop } from '../pixel/PixelSceneBackdrop';
import {
  OnlineRoomClient,
  type RoomSessionCredentials,
} from '../services/roomClient';
import { PixelUiIcon } from './ui/PixelUiIcon';

export interface OnlineModePresentation {
  mode: OnlineRoomMode;
  title: string;
  tagline: string;
  icon: PixelIconName;
  panelClass: string;
  iconBorderClass: string;
  accentTextClass: string;
  badges: readonly string[];
}

export const ONLINE_MODE_PRESENTATIONS: readonly OnlineModePresentation[] = [
  {
    mode: 'versus',
    title: 'VERSUS ONLINE',
    tagline: 'Duelo simultáneo',
    icon: 'swords',
    panelClass: 'rpg-panel-red hover:bg-[#361D2E]',
    iconBorderClass: 'border-[#D87872]',
    accentTextClass: 'text-[#F2ACA6]',
    badges: [],
  },
  {
    mode: 'survival',
    title: 'SUPERVIVENCIA',
    tagline: 'Último en pie',
    icon: 'heart',
    panelClass: 'rpg-panel-emerald hover:bg-[#1A3533]',
    iconBorderClass: 'border-[#557A70]',
    accentTextClass: 'text-[#7FB5A4]',
    badges: [],
  },
  {
    mode: 'tower-rush',
    title: 'TOWER RUSH',
    tagline: 'Carrera de pisos',
    icon: 'crown',
    panelClass: 'rpg-panel-gold hover:bg-[#362C15]',
    iconBorderClass: 'border-[#D99B26]',
    accentTextClass: 'text-[#F0C66A]',
    badges: [],
  },
  {
    mode: 'capitan-otaku',
    title: 'CAPITÁN OTAKU',
    tagline: 'Apuestas a bordo',
    icon: 'flag',
    panelClass: 'rpg-panel-cyan hover:bg-[#1D314F]',
    iconBorderClass: 'border-[#77D8D5]',
    accentTextClass: 'text-[#77D8D5]',
    badges: [],
  },
];

function getPoolFilterLabel(poolFilter: PublicRoomSummaryDTO['poolFilter']): string {
  if (poolFilter === 'franchise') return 'Animes';
  if (poolFilter === 'category') return 'Géneros';
  return 'Todas';
}

function getRoomBadges(room: PublicRoomSummaryDTO): string[] {
  const badges: string[] = [];
  if (room.mode === 'tower-rush') {
    badges.push(`${room.towerFloors ?? 7} pisos`);
  }
  if (room.mode === 'survival') {
    badges.push(`${room.initialLives ?? 3} vidas`);
  }
  if (room.mode === 'capitan-otaku') {
    if (room.captainWinMode === 'points') {
      badges.push(`Meta ${room.captainTargetScore ?? 20} pts`);
    } else {
      badges.push(`${room.captainRounds ?? 7} rondas`);
    }
    badges.push(`${room.captainTurnSeconds ?? 15}s`);
    return badges;
  }
  if (room.topicMode === 'manual') {
    const topic = getTopicById(room.selectedTopicId);
    badges.push(topic ? topic.name : room.selectedTopicId);
  } else {
    badges.push(`Ruleta · ${getPoolFilterLabel(room.poolFilter)}`);
  }
  return badges;
}

export interface PublicOnlineDirectoryViewProps {
  mode: OnlineRoomMode;
  accountUsername?: string | null;
  activeAvatarId?: string;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onOpenSettings: () => void;
  onBack: () => void;
  onJoinRoomCode: (code: string, mode: OnlineRoomMode) => void;
  onCreateRoom?: (mode: OnlineRoomMode) => void;
  onQuickMatchJoined?: (seed: {
    code: string;
    playerId: string;
    playerToken: string;
    state: OnlineRoomState;
  }) => void;
}

type DirectoryConnectionStatus = 'loading' | 'connected' | 'disconnected' | 'error';

export const PublicOnlineDirectoryView: React.FC<PublicOnlineDirectoryViewProps> = ({
  mode,
  accountUsername = null,
  activeAvatarId,
  soundEnabled,
  onToggleSound,
  onOpenSettings,
  onBack,
  onJoinRoomCode,
  onCreateRoom,
  onQuickMatchJoined,
}) => {
  const presentation =
    ONLINE_MODE_PRESENTATIONS.find((p) => p.mode === mode) ??
    ONLINE_MODE_PRESENTATIONS[0];

  const [rooms, setRooms] = useState<readonly PublicRoomSummaryDTO[]>([]);
  const [status, setStatus] = useState<DirectoryConnectionStatus>('loading');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [quickMatchState, setQuickMatchState] = useState<'idle' | 'searching' | 'matched'>('idle');
  const [joiningCode, setJoiningCode] = useState<string | null>(null);
  const createGuardRef = useRef(false);
  const quickMatchJoinedCallbackRef = useRef(onQuickMatchJoined);
  quickMatchJoinedCallbackRef.current = onQuickMatchJoined;
  const quickMatchActiveRef = useRef(false);

  const clientRef = useRef<OnlineRoomClient | null>(null);
  const activeModeRef = useRef<OnlineRoomMode>(mode);
  const subscribedModeRef = useRef<OnlineRoomMode | null>(null);

  useEffect(() => {
    activeModeRef.current = mode;
    quickMatchActiveRef.current = false;
    setRooms([]);
    setStatus('loading');
    setErrorMessage(null);
    setQuickMatchState('idle');
    setJoiningCode(null);

    if (!clientRef.current) {
      clientRef.current = new OnlineRoomClient({
        onState: () => {},
        onJoined: (creds: RoomSessionCredentials, state: OnlineRoomState) => {
          quickMatchActiveRef.current = false;
          setQuickMatchState('matched');
          setJoiningCode(null);
          // Cerrar el socket del directorio SIN enviar room:leave para que OnlineRoomScreen
          // reanude la misma plaza mediante room:rejoin.
          clientRef.current?.unsubscribeDirectory();
          clientRef.current?.detachForHandoff();
          clientRef.current = null;
          quickMatchJoinedCallbackRef.current?.({
            code: creds.code,
            playerId: creds.playerId,
            playerToken: creds.playerToken,
            state,
          });
        },
        onKicked: () => {},
        onError: (msg) => {
          quickMatchActiveRef.current = false;
          setQuickMatchState('idle');
          setJoiningCode(null);
          setStatus('error');
          setErrorMessage(msg);
        },
        onReconnectingChange: (reconnecting) => {
          if (reconnecting) {
            setStatus('disconnected');
          }
        },
        onDirectorySnapshot: (snapshot) => {
          if (snapshot.mode !== activeModeRef.current) return;
          setRooms(snapshot.rooms);
          setStatus('connected');
          setErrorMessage(null);
        },
        onDirectoryUpdated: (update) => {
          if (update.mode !== activeModeRef.current) return;
          setRooms(update.rooms);
          setStatus('connected');
          setErrorMessage(null);
        },
        onQuickMatchStatus: (qm) => {
          if (qm.status === 'searching') {
            quickMatchActiveRef.current = true;
            setQuickMatchState('searching');
            setErrorMessage(null);
          } else if (qm.status === 'cancelled') {
            quickMatchActiveRef.current = false;
            setQuickMatchState('idle');
          } else if (qm.status === 'matched') {
            quickMatchActiveRef.current = false;
            setQuickMatchState('matched');
          }
        },
      });
    }

    const client = clientRef.current;
    if (subscribedModeRef.current && subscribedModeRef.current !== mode) {
      client.cancelQuickMatch();
      client.unsubscribeDirectory(subscribedModeRef.current);
    }
    subscribedModeRef.current = mode;
    client.subscribeDirectory(mode);

    return () => {
      if (quickMatchActiveRef.current) {
        client.cancelQuickMatch();
        quickMatchActiveRef.current = false;
      }
      if (subscribedModeRef.current === mode) {
        client.unsubscribeDirectory(mode);
        subscribedModeRef.current = null;
      }
    };
  }, [mode]);

  useEffect(() => {
    return () => {
      const client = clientRef.current;
      if (client) {
        client.cancelQuickMatch();
        client.unsubscribeDirectory();
        client.disconnect();
        clientRef.current = null;
      }
    };
  }, []);

  const handleRetry = () => {
    setStatus('loading');
    setErrorMessage(null);
    clientRef.current?.subscribeDirectory(mode);
  };

  const handleCreateClick = () => {
    if (!onCreateRoom || createGuardRef.current) return;
    if (quickMatchActiveRef.current) {
      clientRef.current?.cancelQuickMatch();
      quickMatchActiveRef.current = false;
      setQuickMatchState('idle');
    }
    createGuardRef.current = true;
    onCreateRoom(mode);
    window.setTimeout(() => {
      createGuardRef.current = false;
    }, 800);
  };

  const handleQuickMatchClick = () => {
    if (!onQuickMatchJoined || quickMatchState === 'searching' || quickMatchState === 'matched') {
      return;
    }
    setErrorMessage(null);
    quickMatchActiveRef.current = true;
    setQuickMatchState('searching');
    clientRef.current?.requestQuickMatch({
      mode,
      playerName: accountUsername || 'Jugador',
      ...(activeAvatarId ? { avatarId: activeAvatarId } : {}),
    });
  };

  const handleCancelQuickMatch = () => {
    quickMatchActiveRef.current = false;
    setQuickMatchState('idle');
    clientRef.current?.cancelQuickMatch();
  };

  const handleDirectJoin = (room: PublicRoomSummaryDTO) => {
    if (joiningCode !== null || quickMatchState === 'matched') return;
    if (quickMatchActiveRef.current) {
      clientRef.current?.cancelQuickMatch();
      quickMatchActiveRef.current = false;
      setQuickMatchState('idle');
    }
    if (onQuickMatchJoined) {
      setErrorMessage(null);
      setJoiningCode(room.code);
      clientRef.current?.joinRoom(
        room.code,
        accountUsername || 'Jugador',
        activeAvatarId
      );
      return;
    }
    onJoinRoomCode(room.code, room.mode);
  };

  return (
    <div
      data-testid={`public-directory-view-${mode}`}
      className="app-screen-shell relative w-full bg-[#101426] text-[#F2E8D5] flex flex-col"
    >
      <PixelSceneBackdrop variant="select" dimLevel="medium" />

      <header className="safe-top-bar relative z-10 border-b-4 border-[#080B16] bg-[#151B32]/95 px-4 py-3 sm:px-8">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
          <button
            type="button"
            data-testid="public-directory-back-btn"
            onClick={onBack}
            className="rpg-btn rpg-btn-slate min-h-[44px] px-4 py-2 font-pixel-body text-sm font-bold"
          >
            <PixelIcon name="arrowLeft" size={16} />
            Volver
          </button>

          <div className="flex items-center gap-2">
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

      <main className="relative z-10 mx-auto w-full max-w-5xl flex-1 px-4 py-6 pb-20 sm:px-8 sm:py-8">
        {/* Identificación del modo seleccionado */}
        <section className={`${presentation.panelClass} p-5 sm:p-6`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-4 min-w-0">
              <div
                className={`rpg-inset flex h-13 w-13 shrink-0 items-center justify-center ${presentation.iconBorderClass}`}
              >
                <PixelIcon name={presentation.icon} size={30} />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="font-pixel-title text-lg sm:text-xl text-[#FFFDF7] px-text-shadow">
                    {presentation.title}
                  </h1>
                  <span className="border border-[#F0C66A]/60 bg-[#2B2210] px-2 py-0.5 font-pixel-hud text-xs tracking-wider text-[#FCE6A6]">
                    Online
                  </span>
                </div>
                <p className={`mt-1 font-pixel-body text-xs sm:text-sm ${presentation.accentTextClass}`}>
                  {presentation.tagline}
                </p>
              </div>
            </div>

            <span
              data-testid="public-directory-status"
              data-status={status}
              className={`border px-2.5 py-1 font-pixel-hud text-xs uppercase ${
                status === 'connected'
                  ? 'border-[#33B57E]/70 bg-[#122D23] text-[#7FE0B4]'
                  : status === 'loading'
                    ? 'border-[#F0C66A]/70 bg-[#2A200D] text-[#F0C66A]'
                    : 'border-[#E15759]/70 bg-[#2E141C] text-[#F2ACA6]'
              }`}
            >
              {status === 'connected'
                ? 'En vivo'
                : status === 'loading'
                  ? 'Conectando...'
                  : 'Desconectado'}
            </span>
          </div>

          {/* Acciones principales (CREAR SALA y PARTIDA RÁPIDA activos) */}
          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {quickMatchState === 'searching' ? (
              <button
                type="button"
                data-testid="public-directory-quickmatch-cancel-btn"
                onClick={handleCancelQuickMatch}
                className="rpg-btn rpg-btn-red min-h-[50px] px-4 py-2.5 font-pixel-title text-xs tracking-wider flex-col gap-0.5"
              >
                <span>CANCELAR</span>
                <span className="font-pixel-body text-[10px] font-normal text-[#F2ACA6]">
                  Buscando rival...
                </span>
              </button>
            ) : (
              <button
                type="button"
                disabled={!onQuickMatchJoined || quickMatchState === 'matched'}
                data-testid="public-directory-quickmatch-btn"
                onClick={handleQuickMatchClick}
                className="rpg-btn rpg-btn-emerald min-h-[50px] px-4 py-2.5 font-pixel-title text-xs tracking-wider disabled:opacity-65 disabled:cursor-not-allowed"
              >
                <PixelIcon name="swords" size={16} />
                <span>
                  {quickMatchState === 'matched' ? 'ENTRANDO...' : 'PARTIDA RÁPIDA'}
                </span>
              </button>
            )}
            <button
              type="button"
              disabled={!onCreateRoom}
              data-testid="public-directory-create-btn"
              onClick={handleCreateClick}
              className="rpg-btn rpg-btn-gold min-h-[50px] px-4 py-2.5 font-pixel-title text-xs tracking-wider disabled:opacity-65 disabled:cursor-not-allowed"
            >
              <PixelIcon name="crown" size={16} tone="dark" />
              <span>CREAR SALA</span>
            </button>
          </div>
          {quickMatchState === 'searching' && (
            <p
              role="status"
              data-testid="public-directory-quickmatch-status"
              className="mt-2 text-center font-pixel-body text-xs text-[#77D8D5]"
            >
              Buscando sala compatible en {presentation.title}...
            </p>
          )}
        </section>

        {/* Directorio público en vivo */}
        <section
          aria-label="Salas públicas disponibles"
          className="rpg-panel mt-6 p-5 sm:p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-pixel-title text-sm sm:text-base text-[#F0C66A]">
              <PixelUiIcon name="globe" size={20} />
              SALAS PÚBLICAS
            </h2>
            <span
              data-testid="public-directory-count"
              className="font-pixel-hud text-sm text-[#9EB2D4]"
            >
              {rooms.length}
            </span>
          </div>

          {errorMessage && (
            <div
              role="alert"
              data-testid="public-directory-error"
              className="mt-4 flex flex-wrap items-center justify-between gap-2 border-2 border-[#E15759] bg-[#2E141C] px-4 py-2.5 text-sm text-[#F2ACA6]"
            >
              <span>{errorMessage}</span>
              <button
                type="button"
                onClick={handleRetry}
                className="rpg-btn rpg-btn-slate min-h-[34px] px-3 py-1 font-pixel-body text-xs font-bold"
              >
                Reintentar
              </button>
            </div>
          )}

          {status === 'loading' && rooms.length === 0 ? (
            <div
              data-testid="public-directory-loading"
              className="rpg-inset mt-4 p-6 text-center font-pixel-body text-sm text-[#9EB2D4]"
            >
              Buscando salas públicas...
            </div>
          ) : rooms.length === 0 ? (
            <div
              data-testid="public-directory-empty"
              className="rpg-inset mt-4 p-6 text-center font-pixel-body text-sm text-[#C4D0E5]"
            >
              No hay salas abiertas en este modo.
            </div>
          ) : (
            <ul
              data-testid="public-directory-list"
              className="mt-4 space-y-3"
            >
              {rooms.map((room) => {
                const badges = getRoomBadges(room);
                return (
                  <li
                    key={room.code}
                    data-testid={`public-directory-room-${room.code}`}
                    className="rpg-inset flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-pixel-title text-sm text-[#FFFDF7]">
                          {room.code}
                        </span>
                        <span className="border border-[#33B57E]/60 bg-[#122D23] px-2 py-0.5 font-pixel-hud text-xs text-[#7FE0B4]">
                          En espera
                        </span>
                        <span className="border border-[#394D70] bg-[#101426] px-2 py-0.5 font-pixel-hud text-xs text-[#F0C66A]">
                          {room.playerCount}/{room.maxPlayers}
                        </span>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {badges.map((badge) => (
                          <span
                            key={badge}
                            className="border border-[#394D70] bg-[#151E34] px-2 py-0.5 font-pixel-body text-xs text-[#C4D0E5]"
                          >
                            {badge}
                          </span>
                        ))}
                      </div>
                    </div>

                    <button
                      type="button"
                      data-testid={`public-directory-join-${room.code}`}
                      disabled={joiningCode !== null || quickMatchState === 'matched'}
                      onClick={() => handleDirectJoin(room)}
                      className="rpg-btn rpg-btn-gold min-h-[44px] w-full shrink-0 px-5 py-2 font-pixel-title text-xs sm:w-auto disabled:opacity-60"
                    >
                      {joiningCode === room.code ? 'Uniendo...' : 'Unirse'}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
};
