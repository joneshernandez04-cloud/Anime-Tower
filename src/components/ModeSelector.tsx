import React from 'react';
import type { OnlineRoomMode } from '../game/roomTypes';
import type {
  GameMode,
  PlayerStats,
  SurvivalConfig,
  VersusSessionState,
} from '../game/types';
import { getAvatarById } from '../game/avatarCatalog';
import { PixelIcon } from '../pixel/PixelIcons';
import { PixelSceneBackdrop } from '../pixel/PixelSceneBackdrop';
import { AnimeTowerEmblem } from './AnimeTowerEmblem';
import { AvatarPortrait } from './AvatarSprite';

interface ModeSelectorProps {
  stats: PlayerStats;
  versusSession: VersusSessionState;
  survivalConfig?: SurvivalConfig;
  activeAvatarId?: string;
  onSelectMode: (mode: GameMode) => void;
  onOpenAvatars?: () => void;
  onOpenOnlineRoom: (mode?: OnlineRoomMode) => void;
  onBack: () => void;
  onOpenSettings: () => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
}

export const ModeSelector: React.FC<ModeSelectorProps> = ({
  stats,
  versusSession,
  survivalConfig,
  activeAvatarId,
  onSelectMode,
  onOpenAvatars,
  onOpenOnlineRoom,
  onBack,
  onOpenSettings,
  soundEnabled,
  onToggleSound,
}) => {
  const activeAvatar = getAvatarById(activeAvatarId);
  return (
    <div className="app-screen-shell relative w-full bg-[#101426] text-[#F2E8D5] flex flex-col">
      <PixelSceneBackdrop variant="select" dimLevel="medium" />

      {/* Retro Game Shell Top HUD Strip */}
      <header className="safe-top-bar relative z-10 border-b-4 border-[#080B16] bg-[#151B32]/95 px-4 py-3 sm:px-8">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="rpg-btn rpg-btn-slate min-h-[44px] px-3.5 py-2 font-pixel-body text-sm sm:text-base font-bold"
            >
              <PixelIcon name="arrowLeft" size={18} />
              Menú
            </button>
            <div className="hidden sm:block">
              <AnimeTowerEmblem compact />
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {onOpenAvatars && (
              <button
                type="button"
                data-testid="mode-avatars-btn"
                onClick={onOpenAvatars}
                className="rpg-btn rpg-btn-cyan min-h-[44px] px-3 py-1.5 font-pixel-body text-xs sm:text-sm font-bold whitespace-nowrap"
              >
                <AvatarPortrait
                  avatarId={activeAvatar.id}
                  size={22}
                  alt=""
                />
                <span>Avatares</span>
              </button>
            )}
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

      {/* Mode Selection Stage */}
      <main className="safe-bottom-bar relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-4 py-8 sm:px-8 sm:py-12">
        <div className="max-w-2xl">
          <p className="font-pixel-hud text-xl tracking-[0.16em] text-[#77D8D5] px-text-shadow uppercase">
            SELECCIÓN DE MODALIDAD
          </p>
          <h1 className="mt-1.5 font-pixel-title text-xl sm:text-2xl lg:text-3xl leading-[1.4] text-[#F0C66A] px-text-shadow-lg">
            ELIGE TU ASCENSO
          </h1>
          <p className="mt-2.5 font-pixel-body text-base text-[#D8CCB6] px-text-shadow">
            En todas las modalidades cada respuesta válida queda sellada para el resto de la partida y dispones de 30 segundos por turno.
          </p>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-2">
          {/* Classic 7-Level Pagoda Card */}
          <button
            type="button"
            data-testid="mode-classic-btn"
            onClick={() => onSelectMode('classic')}
            className="rpg-panel-cyan group flex flex-col justify-between p-5 sm:p-6 text-left hover:bg-[#2A3759] active:translate-y-[2px] cursor-pointer"
          >
            <div>
              <div className="flex items-center justify-between gap-3">
                <div className="rpg-inset flex h-13 w-13 items-center justify-center">
                  <PixelIcon name="crown" size={30} />
                </div>
                <span className="font-pixel-hud text-2xl tracking-[0.12em] text-[#77D8D5]">
                  7 NIVELES
                </span>
              </div>

              <h2 className="mt-5 font-pixel-title text-base sm:text-lg leading-snug text-[#F2E8D5] group-hover:text-[#F0C66A] px-text-shadow">
                TORRE CLÁSICA
              </h2>
              <p className="mt-2.5 font-pixel-body text-sm sm:text-base leading-relaxed text-[#D8CCB6]">
                Supera 7 pisos progresivos desde Fácil hasta Muy difícil con 2 o 3 trampas planificadas. Reserva tus cartas clave para conquistar la cima.
              </p>

              <ul className="mt-5 space-y-2.5 font-pixel-body text-sm text-[#F2E8D5]">
                <li className="flex items-center gap-2.5">
                  <PixelIcon name="crown" size={16} />
                  <span>Objetivo claro: corona el nivel 7</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <PixelIcon name="shield" size={16} />
                  <span>Trampas cebo prearmadas con 1–3 escapes</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <PixelIcon name="clock" size={16} />
                  <span>30 segundos por pregunta</span>
                </li>
              </ul>
            </div>

            <div className="mt-7 flex items-center justify-between gap-2 border-t-2 border-[#394D70] pt-4">
              <div className="font-pixel-hud text-xl text-[#C4D0E5]">
                <span className="text-[#F0C66A]">{stats.maxLevelRecord}/7</span> RÉCORD ·{' '}
                <span className="text-[#77D8D5]">{stats.gamesCompleted}</span>{' '}
                {stats.gamesCompleted === 1 ? 'CIMA' : 'CIMAS'}
              </div>
              <span className="inline-flex shrink-0 items-center gap-1.5 font-pixel-title text-xs text-[#77D8D5] group-hover:text-[#F0C66A]">
                ELEGIR
                <PixelIcon name="chevronRight" size={14} />
              </span>
            </div>
          </button>

          {/* Infinite Adaptive Mode Card */}
          <button
            type="button"
            data-testid="mode-infinite-btn"
            onClick={() => onSelectMode('infinite')}
            className="rpg-panel-violet group flex flex-col justify-between p-5 sm:p-6 text-left hover:bg-[#272752] active:translate-y-[2px] cursor-pointer"
          >
            <div>
              <div className="flex items-center justify-between gap-3">
                <div className="rpg-inset flex h-13 w-13 items-center justify-center">
                  <PixelIcon name="infinity" size={30} />
                </div>
                <span className="font-pixel-hud text-2xl tracking-[0.12em] text-[#C9ADF0]">
                  ADAPTATIVO · ∞
                </span>
              </div>

              <h2 className="mt-5 font-pixel-title text-base sm:text-lg leading-snug text-[#F2E8D5] group-hover:text-[#F0C66A] px-text-shadow">
                MODO INFINITO
              </h2>
              <p className="mt-2.5 font-pixel-body text-sm sm:text-base leading-relaxed text-[#D8CCB6]">
                Asciende pisos sin techo. La torre analiza exactamente qué respuestas gastas y forja nuevas trampas contra ti hasta dejarte sin salidas.
              </p>

              <ul className="mt-5 space-y-2.5 font-pixel-body text-sm text-[#F2E8D5]">
                <li className="flex items-center gap-2.5">
                  <PixelIcon name="infinity" size={16} />
                  <span>Pisos 1–7 del banco local + IA adaptativa desde el piso 8</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <PixelIcon name="flame" size={16} />
                  <span>1–3 salidas tras P6 y máximo 2 respuestas desde el piso 11</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <PixelIcon name="clock" size={16} />
                  <span>30 segundos fijos en todos los pisos</span>
                </li>
              </ul>
            </div>

            <div className="mt-7 flex items-center justify-between gap-2 border-t-2 border-[#7254A5] pt-4">
              <div className="font-pixel-hud text-xl text-[#C4D0E5]">
                {stats.infiniteGamesPlayed > 0 ? (
                  <>
                    RÉCORD:{' '}
                    <span className="text-[#F0C66A]">PISO {stats.infiniteBestFloor}</span> ·{' '}
                    <span className="text-[#77D8D5]">{stats.infiniteBestScore} PTS</span>
                  </>
                ) : (
                  <span>SIN MARCA AÚN</span>
                )}
              </div>
              <span className="inline-flex shrink-0 items-center gap-1.5 font-pixel-title text-xs text-[#C9ADF0] group-hover:text-[#F0C66A]">
                ELEGIR
                <PixelIcon name="chevronRight" size={14} />
              </span>
            </div>
          </button>

          {/* Local Versus Mode Card (Red vs Blue) */}
          <button
            type="button"
            data-testid="mode-versus-btn"
            onClick={() => onSelectMode('versus')}
            className="rpg-panel-red group flex flex-col justify-between p-5 sm:p-6 text-left hover:bg-[#361D2E] active:translate-y-[2px] cursor-pointer"
          >
            <div>
              <div className="flex items-center justify-between gap-3">
                <div className="rpg-inset flex h-13 w-13 items-center justify-center border-[#D87872]">
                  <PixelIcon name="swords" size={30} />
                </div>
                <span className="font-pixel-hud text-2xl tracking-[0.12em] text-[#F2ACA6]">
                  ROJO VS AZUL
                </span>
              </div>

              <h2 className="mt-5 font-pixel-title text-base sm:text-lg leading-snug text-[#F2E8D5] group-hover:text-[#F0C66A] px-text-shadow">
                MODO VERSUS
              </h2>
              <p className="mt-2.5 font-pixel-body text-sm sm:text-base leading-relaxed text-[#D8CCB6]">
                Duelo local por turnos en el mismo dispositivo. Las respuestas selladas se comparten entre ambos equipos: bloquea al rival y hazlo caer.
              </p>

              <ul className="mt-5 space-y-2.5 font-pixel-body text-sm text-[#F2E8D5]">
                <li className="flex items-center gap-2.5">
                  <PixelIcon name="roulette" size={16} />
                  <span>Elige temática o gira la Ruleta de Temas</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <PixelIcon name="swords" size={16} />
                  <span>Pase de turno + sellado compartido</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <PixelIcon name="clock" size={16} />
                  <span>30 segundos fijos por turno</span>
                </li>
              </ul>
            </div>

            <div className="mt-7 flex items-center justify-between gap-2 border-t-2 border-[#8E4340] pt-4">
              <div className="font-pixel-hud text-xl text-[#C4D0E5]">
                {versusSession.matchesPlayed > 0 ? (
                  <>
                    <span className="text-[#F2ACA6]">ROJO {versusSession.redWins}</span>
                    {' — '}
                    <span className="text-[#77D8D5]">{versusSession.blueWins} AZUL</span>
                  </>
                ) : (
                  <span>2 EQUIPOS · LOCAL</span>
                )}
              </div>
              <span className="inline-flex shrink-0 items-center gap-1.5 font-pixel-title text-xs text-[#F2ACA6] group-hover:text-[#F0C66A]">
                DUELO
                <PixelIcon name="chevronRight" size={14} />
              </span>
            </div>
          </button>

          {/* Local Survival Mode Card (2-4 Players, Lives, Roulette) */}
          <button
            type="button"
            data-testid="mode-survival-btn"
            onClick={() => onSelectMode('survival')}
            className="rpg-panel-emerald group flex flex-col justify-between p-5 sm:p-6 text-left hover:bg-[#1A3533] active:translate-y-[2px] cursor-pointer"
          >
            <div>
              <div className="flex items-center justify-between gap-3">
                <div className="rpg-inset flex h-13 w-13 items-center justify-center border-[#557A70]">
                  <PixelIcon name="heart" size={30} />
                </div>
                <span className="font-pixel-hud text-2xl tracking-[0.12em] text-[#7FB5A4]">
                  2–4 JUGADORES
                </span>
              </div>

              <h2 className="mt-5 font-pixel-title text-base sm:text-lg leading-snug text-[#F2E8D5] group-hover:text-[#F0C66A] px-text-shadow">
                MODO SUPERVIVENCIA
              </h2>
              <p className="mt-2.5 font-pixel-body text-sm sm:text-base leading-relaxed text-[#D8CCB6]">
                Turnos rotativos con vidas personalizables y ruleta de temáticas. Si alguien se queda sin tiempo, pierde 1 vida y la ruleta sortea una torre nueva sin repetir.
              </p>

              <ul className="mt-5 space-y-2.5 font-pixel-body text-sm text-[#F2E8D5]">
                <li className="flex items-center gap-2.5">
                  <PixelIcon name="heart" size={16} />
                  <span>3 vidas por jugador (personalizable de 1 a 5)</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <PixelIcon name="roulette" size={16} />
                  <span>Ruleta inicial y tras cada vida perdida, sin repetir torre</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <PixelIcon name="trophy" size={16} />
                  <span>Podio final: gana el último sobreviviente</span>
                </li>
              </ul>
            </div>

            <div className="mt-7 flex items-center justify-between gap-2 border-t-2 border-[#557A70] pt-4">
              <div className="font-pixel-hud text-xl text-[#C4D0E5]">
                {survivalConfig ? (
                  <>
                    <span className="text-[#7FB5A4]">
                      {survivalConfig.playerCount} JUGADORES
                    </span>
                    {' · '}
                    <span className="text-[#F0C66A]">
                      {survivalConfig.initialLives}{' '}
                      {survivalConfig.initialLives === 1 ? 'VIDA' : 'VIDAS'}
                    </span>
                  </>
                ) : (
                  <span>2–4 JUGADORES · 3 VIDAS</span>
                )}
              </div>
              <span className="inline-flex shrink-0 items-center gap-1.5 font-pixel-title text-xs text-[#7FB5A4] group-hover:text-[#F0C66A]">
                SOBREVIVIR
                <PixelIcon name="chevronRight" size={14} />
              </span>
            </div>
          </button>
        </div>

        {/* Online Multiplayer Rooms Banner (Versus & Survival via Shareable Link) */}
        <section
          aria-label="Salas online a distancia"
          className="rpg-panel-gold mt-6 p-5 sm:p-6"
        >
          <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-2xl">
              <p className="inline-flex items-center gap-2 font-pixel-hud text-xl tracking-[0.14em] text-[#F0C66A] uppercase">
                <PixelIcon name="spark" size={18} />
                MULTIJUGADOR A DISTANCIA · LINK DE INVITACIÓN
              </p>
              <h2 className="mt-1 font-pixel-title text-base sm:text-lg text-[#FFFDF7] px-text-shadow">
                CREAR SALA ONLINE CON AMIGOS
              </h2>
              <p className="mt-2 font-pixel-body text-sm sm:text-base text-[#D8CCB6]">
                Genera una sala privada, comparte el link o código de 6 letras y juega en tiempo real{' '}
                <strong className="text-[#F2ACA6]">Modo Versus (2 jug.)</strong> o{' '}
                <strong className="text-[#7FB5A4]">Supervivencia (2–4 jug.)</strong>{' '}
                con temporizador, ruleta y torres sincronizadas.
              </p>
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap lg:justify-end shrink-0">
              <button
                type="button"
                data-testid="mode-online-versus-btn"
                onClick={() => onOpenOnlineRoom('versus')}
                className="rpg-btn rpg-btn-red min-h-[48px] px-4 py-2 font-pixel-title text-xs tracking-wider"
              >
                <PixelIcon name="swords" size={16} />
                SALA VERSUS
              </button>

              <button
                type="button"
                data-testid="mode-online-survival-btn"
                onClick={() => onOpenOnlineRoom('survival')}
                className="rpg-btn rpg-btn-emerald min-h-[48px] px-4 py-2 font-pixel-title text-xs tracking-wider"
              >
                <PixelIcon name="heart" size={16} />
                SALA SUPERVIVENCIA
              </button>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};
