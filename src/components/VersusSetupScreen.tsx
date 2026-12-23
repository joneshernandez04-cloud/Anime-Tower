import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { sanitizeTeamName } from '../game/storage';
import type { VersusSessionState, VersusStartPreference } from '../game/types';
import { useTwoStepConfirm } from '../hooks/useTwoStepConfirm';
import { PixelIcon } from '../pixel/PixelIcons';
import { PixelSceneBackdrop } from '../pixel/PixelSceneBackdrop';
import { AnimeTowerEmblem } from './AnimeTowerEmblem';
import { resolveDistinctOwnedAvatars } from './OwnedAvatarQuickPicker';
import { PixelUiIcon } from './ui/PixelUiIcon';
import {
  ARCADE_EASE,
  MICRO_INTERACTION_TRANSITION,
  STAGGER_CONTAINER_VARIANTS,
  STAGGER_ITEM_VARIANTS,
} from './ui/ScreenTransition';

interface VersusSetupScreenProps {
  session: VersusSessionState;
  activeAvatarId?: string;
  unlockedAvatarIds?: readonly string[];
  onOpenAvatars?: () => void;
  onUpdateSession: (next: VersusSessionState) => void;
  onResetScoreboard: () => void;
  onOpenRoulette: () => void;
  onOpenManualTopics: () => void;
  onOpenOnlineVersus?: () => void;
  onBack: () => void;
  onOpenSettings: () => void;
  onOpenTutorial?: () => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
}

const START_OPTIONS: Array<{
  value: VersusStartPreference;
  label: string;
  activeClass: string;
}> = [
  { value: 'red', label: 'Rojo', activeClass: 'rpg-btn-red' },
  { value: 'random', label: 'Aleatorio', activeClass: 'rpg-btn-gold' },
  { value: 'blue', label: 'Azul', activeClass: 'rpg-btn-primary' },
];

export const VersusSetupScreen: React.FC<VersusSetupScreenProps> = ({
  session,
  activeAvatarId,
  unlockedAvatarIds = ['classic_climber'],
  onOpenAvatars,
  onUpdateSession,
  onResetScoreboard,
  onOpenRoulette,
  onOpenManualTopics,
  onOpenOnlineVersus,
  onBack,
  onOpenSettings,
  onOpenTutorial,
  soundEnabled,
  onToggleSound,
}) => {
  const redDisplay = sanitizeTeamName(session.redName, 'Equipo Rojo');
  const blueDisplay = sanitizeTeamName(session.blueName, 'Equipo Azul');
  const [resolvedRedAvatarId, resolvedBlueAvatarId] = resolveDistinctOwnedAvatars(
    2,
    [session.redAvatarId, session.blueAvatarId],
    unlockedAvatarIds,
    activeAvatarId
  );
  const {
    isConfirming: isConfirmingReset,
    handlePress: handleResetPress,
    cancel: cancelResetConfirm,
  } = useTwoStepConfirm(3500);
  const [rulesOpen, setRulesOpen] = useState(false);

  useEffect(() => {
    if (!rulesOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setRulesOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [rulesOpen]);

  const handleNameChange = (team: 'red' | 'blue', value: string) => {
    const trimmedMax = value.slice(0, 18);
    if (team === 'red') {
      onUpdateSession({ ...session, redName: trimmedMax });
    } else {
      onUpdateSession({ ...session, blueName: trimmedMax });
    }
  };

  const handleNameBlur = (team: 'red' | 'blue') => {
    if (team === 'red') {
      onUpdateSession({
        ...session,
        redName: sanitizeTeamName(session.redName, 'Equipo Rojo'),
      });
    } else {
      onUpdateSession({
        ...session,
        blueName: sanitizeTeamName(session.blueName, 'Equipo Azul'),
      });
    }
  };

  const handleStartPref = (pref: VersusStartPreference) => {
    onUpdateSession({
      ...session,
      startingPreference: pref,
    });
  };

  return (
    <div
      className="app-screen-shell relative w-full bg-[#101426] text-[#F2E8D5] flex flex-col"
      onClick={() => {
        if (rulesOpen) setRulesOpen(false);
      }}
    >
      <PixelSceneBackdrop variant="select" dimLevel="medium" />

      {/* Top Retro HUD Strip */}
      <header className="safe-top-bar relative z-10 border-b-4 border-[#080B16] bg-[#151B32]/95 px-4 py-3 sm:px-8">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <motion.button
              type="button"
              onClick={onBack}
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.97 }}
              transition={MICRO_INTERACTION_TRANSITION}
              className="rpg-btn rpg-btn-slate min-h-[44px] px-3.5 py-2 font-pixel-body text-sm sm:text-base font-bold"
            >
              <PixelUiIcon name="arrow-left" size={16} />
              Volver
            </motion.button>
            <div className="hidden sm:block">
              <AnimeTowerEmblem compact />
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <motion.button
              type="button"
              onClick={onToggleSound}
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.96 }}
              transition={MICRO_INTERACTION_TRANSITION}
              aria-label={soundEnabled ? 'Silenciar sonido' : 'Activar sonido'}
              className="rpg-btn rpg-btn-slate h-11 w-11 p-0"
            >
              <PixelUiIcon name={soundEnabled ? 'volume-on' : 'volume-off'} size={20} />
            </motion.button>
            <motion.button
              type="button"
              onClick={onOpenSettings}
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.96 }}
              transition={MICRO_INTERACTION_TRANSITION}
              aria-label="Abrir configuración"
              className="rpg-btn rpg-btn-slate h-11 w-11 p-0"
            >
              <PixelUiIcon name="settings" size={20} />
            </motion.button>
          </div>
        </div>
      </header>

      {/* Main Versus Setup Stage */}
      <main className="safe-bottom-bar relative z-10 mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center px-4 py-7 sm:px-8 sm:py-10">
        <div>
          <p className="inline-flex items-center gap-2 font-pixel-hud text-xl tracking-[0.16em] text-[#F2ACA6] px-text-shadow uppercase">
            <PixelIcon name="swords" size={18} />
            MODO VERSUS
          </p>
          <h1 className="mt-1.5 font-pixel-title text-xl sm:text-2xl lg:text-3xl leading-[1.4] text-[#F0C66A] px-text-shadow-lg">
            PREPARA EL DUELO
          </h1>
          <div className="relative mt-2.5 flex flex-wrap items-center gap-2">
            {['1v1', 'Local', '30s', 'Selladas'].map((badge) => (
              <span
                key={badge}
                className="border border-[#394D70] bg-[#151B32]/90 px-2.5 py-0.5 font-pixel-hud text-sm tracking-wider text-[#F0C66A]"
              >
                {badge}
              </span>
            ))}
            <button
              type="button"
              aria-label="Ver tutorial de Versus"
              aria-expanded={onOpenTutorial ? undefined : rulesOpen}
              onClick={(event) => {
                event.stopPropagation();
                if (onOpenTutorial) {
                  onOpenTutorial();
                  return;
                }
                setRulesOpen((prev) => !prev);
              }}
              className="rpg-btn rpg-btn-slate h-7 w-7 p-0"
            >
              <PixelUiIcon name="help" size={16} />
            </button>
            <AnimatePresence>
              {rulesOpen && (
                <motion.div
                  role="dialog"
                  aria-label="Reglas de Versus"
                  initial={{ opacity: 0, y: -4, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -4, scale: 0.96 }}
                  transition={{ duration: 0.14, ease: ARCADE_EASE }}
                  onClick={(event) => event.stopPropagation()}
                  className="rpg-panel-gold absolute left-0 top-9 z-30 w-72 p-3 shadow-2xl"
                >
                  <p className="font-pixel-body text-xs leading-snug text-[#F2E8D5]">
                    Un piso por turno (30s) con pase entre equipos. Cada respuesta sellada queda bloqueada para ambos bandos; en revanchas alterna el primer turno.
                  </p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* Persistent Local Series Scoreboard */}
        <section
          aria-label="Marcador local de la serie"
          className="rpg-panel mt-6 p-4 sm:p-5"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-3 sm:gap-5">
              <div className="flex items-center gap-2">
                <PixelIcon name="trophy" size={20} />
                <span className="font-pixel-title text-xs text-[#F0C66A] px-text-shadow">
                  SERIE LOCAL
                </span>
              </div>

              <div
                data-testid="versus-setup-scoreboard"
                className="rpg-inset flex w-full sm:w-auto max-w-full flex-wrap items-center justify-center gap-2 sm:gap-3 px-3 sm:px-4 py-2 font-pixel-hud text-xl sm:text-3xl leading-none"
              >
                <span className="text-[#F2ACA6] truncate max-w-[96px] sm:max-w-[180px]">
                  {redDisplay}
                </span>
                <strong
                  data-testid="versus-red-wins"
                  className="text-[#FFFDF7]"
                >
                  {session.redWins}
                </strong>
                <span className="text-[#A6B4CC]">—</span>
                <strong
                  data-testid="versus-blue-wins"
                  className="text-[#FFFDF7]"
                >
                  {session.blueWins}
                </strong>
                <span className="text-[#77D8D5] truncate max-w-[96px] sm:max-w-[180px]">
                  {blueDisplay}
                </span>
              </div>

              <span className="font-pixel-body text-xs sm:text-sm font-semibold text-[#C4D0E5]">
                {session.matchesPlayed}{' '}
                {session.matchesPlayed === 1 ? 'duelo jugado' : 'duelos jugados'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
              {isConfirmingReset && (
                <button
                  type="button"
                  data-testid="versus-reset-scoreboard-cancel-btn"
                  onClick={cancelResetConfirm}
                  className="rpg-btn rpg-btn-slate min-h-[44px] px-3.5 py-2 font-pixel-body text-sm font-bold"
                >
                  Cancelar
                </button>
              )}
              <button
                type="button"
                data-testid="versus-reset-scoreboard-btn"
                aria-live="polite"
                disabled={session.matchesPlayed === 0}
                onClick={() => handleResetPress(onResetScoreboard)}
                className={`rpg-btn min-h-[44px] px-3.5 py-2 font-pixel-body text-sm font-bold disabled:opacity-45 disabled:cursor-not-allowed ${
                  isConfirmingReset ? 'rpg-btn-red' : 'rpg-btn-slate'
                }`}
              >
                <PixelUiIcon name="trash" size={16} />
                {isConfirmingReset ? '¿Confirmar reinicio?' : 'Reiniciar'}
              </button>
            </div>
          </div>
        </section>

        {/* Editable Red & Blue Team Cards */}
        <motion.div
          variants={STAGGER_CONTAINER_VARIANTS}
          initial="hidden"
          animate="visible"
          className="mt-5 grid grid-cols-1 gap-5 md:grid-cols-2"
        >
          {/* Red Team Panel */}
          <motion.section
            variants={STAGGER_ITEM_VARIANTS}
            aria-label="Configuración del Equipo Rojo"
            className="rpg-panel-red p-5 sm:p-6"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="rpg-inset flex h-11 w-11 items-center justify-center border-[#D87872]">
                  <PixelIcon name="flame" size={24} />
                </div>
                <h2 className="font-pixel-title text-sm text-[#FFFDF7] px-text-shadow">
                  EQUIPO ROJO
                </h2>
              </div>
              <span className="font-pixel-hud text-2xl leading-none text-[#F2ACA6]">
                {session.redWins} {session.redWins === 1 ? 'VIC.' : 'VICS.'}
              </span>
            </div>

            <div className="mt-4">
              <label
                htmlFor="versus-red-name"
                className="block font-pixel-body text-xs sm:text-sm font-semibold text-[#F2E8D5]"
              >
                Nombre
              </label>
              <input
                id="versus-red-name"
                data-testid="versus-red-name-input"
                type="text"
                maxLength={18}
                value={session.redName}
                onChange={(e) => handleNameChange('red', e.target.value)}
                onBlur={() => handleNameBlur('red')}
                placeholder="Equipo Rojo"
                className="rpg-input mt-2 h-11 w-full px-3.5 text-base font-semibold"
              />
            </div>
          </motion.section>

          {/* Blue Team Panel */}
          <motion.section
            variants={STAGGER_ITEM_VARIANTS}
            aria-label="Configuración del Equipo Azul"
            className="rpg-panel-blue p-5 sm:p-6"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="rpg-inset flex h-11 w-11 items-center justify-center border-[#39B9D0]">
                  <PixelIcon name="shield" size={24} />
                </div>
                <h2 className="font-pixel-title text-sm text-[#FFFDF7] px-text-shadow">
                  EQUIPO AZUL
                </h2>
              </div>
              <span className="font-pixel-hud text-2xl leading-none text-[#77D8D5]">
                {session.blueWins} {session.blueWins === 1 ? 'VIC.' : 'VICS.'}
              </span>
            </div>

            <div className="mt-4">
              <label
                htmlFor="versus-blue-name"
                className="block font-pixel-body text-xs sm:text-sm font-semibold text-[#F2E8D5]"
              >
                Nombre
              </label>
              <input
                id="versus-blue-name"
                data-testid="versus-blue-name-input"
                type="text"
                maxLength={18}
                value={session.blueName}
                onChange={(e) => handleNameChange('blue', e.target.value)}
                onBlur={() => handleNameBlur('blue')}
                placeholder="Equipo Azul"
                className="rpg-input mt-2 h-11 w-full px-3.5 text-base font-semibold"
              />
            </div>
          </motion.section>
        </motion.div>

        {/* Starting Team Preference & Topic Mode Launchers */}
        <section className="rpg-panel-dark mt-5 p-5 sm:p-6">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h2 className="font-pixel-title text-xs text-[#F0C66A] px-text-shadow">
                PRIMER TURNO
              </h2>
              <div
                role="radiogroup"
                aria-label="Equipo inicial"
                className="mt-3 flex flex-wrap gap-2"
              >
                {START_OPTIONS.map((opt) => {
                  const selected = session.startingPreference === opt.value;
                  return (
                    <motion.button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      data-testid={`versus-start-${opt.value}`}
                      onClick={() => handleStartPref(opt.value)}
                      whileHover={{ y: -1 }}
                      whileTap={{ scale: 0.97 }}
                      transition={MICRO_INTERACTION_TRANSITION}
                      className={`rpg-btn min-h-[44px] px-3.5 py-2 font-pixel-body text-sm font-bold ${
                        selected ? opt.activeClass : 'rpg-btn-slate text-[#C4D0E5]'
                      }`}
                    >
                      {opt.label}
                    </motion.button>
                  );
                })}
              </div>
            </div>

            {/* Primary Versus Topic Mode Actions */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center shrink-0">
              <motion.button
                type="button"
                data-testid="versus-open-roulette-btn"
                onClick={onOpenRoulette}
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.97 }}
                transition={MICRO_INTERACTION_TRANSITION}
                className="rpg-btn rpg-btn-gold min-h-[52px] px-5 py-2 font-pixel-title text-xs sm:text-sm tracking-wider"
              >
                <PixelIcon name="roulette" size={20} tone="dark" />
                Ruleta
              </motion.button>

              <motion.button
                type="button"
                data-testid="versus-open-topics-btn"
                onClick={onOpenManualTopics}
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.97 }}
                transition={MICRO_INTERACTION_TRANSITION}
                className="rpg-btn rpg-btn-primary min-h-[52px] px-5 py-2 font-pixel-title text-xs sm:text-sm tracking-wider"
              >
                <PixelUiIcon name="gamepad" size={20} />
                Temática
              </motion.button>
            </div>
          </div>

          {onOpenOnlineVersus && (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t-2 border-[#394D70] pt-4">
              <span className="inline-flex items-center gap-2 font-pixel-hud text-sm tracking-wider text-[#77D8D5]">
                <PixelUiIcon name="globe" size={16} />
                Versus a distancia
              </span>
              <motion.button
                type="button"
                data-testid="versus-create-online-room-btn"
                onClick={onOpenOnlineVersus}
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.97 }}
                transition={MICRO_INTERACTION_TRANSITION}
                className="rpg-btn rpg-btn-red min-h-[44px] shrink-0 px-4 py-2 font-pixel-title text-xs tracking-wider"
              >
                <PixelUiIcon name="globe" size={16} />
                Sala online
              </motion.button>
            </div>
          )}
        </section>
      </main>
    </div>
  );
};
