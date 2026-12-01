import React, { useEffect, useState } from 'react';
import type { GameSettings, PlayerStats } from '../game/types';
import { PixelIcon } from '../pixel/PixelIcons';
import { TopicPixelIcon } from '../pixel/TopicPixelIcons';

interface ModalShellProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}

const ModalShell: React.FC<ModalShellProps> = ({
  title,
  subtitle,
  onClose,
  children,
}) => {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#080B16]/82 p-4 overflow-y-auto"
    >
      <div className="rpg-panel my-auto w-full max-w-2xl p-5 sm:p-7">
        <div className="flex items-start justify-between gap-4 border-b-2 border-[#394D70] pb-4">
          <div>
            <h2 className="font-pixel-title text-base sm:text-xl leading-snug text-[#F0C66A] px-text-shadow">
              {title.toUpperCase()}
            </h2>
            {subtitle && (
              <p className="mt-1.5 font-pixel-body text-sm text-[#D8CCB6]">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Cerrar ${title}`}
            className="rpg-btn rpg-btn-slate h-10 w-10 p-0 shrink-0"
          >
            <PixelIcon name="cross" size={16} />
          </button>
        </div>
        <div className="mt-5">{children}</div>
      </div>
    </div>
  );
};

/* ---------------- STATISTICS MODAL ---------------- */

interface StatsModalProps {
  stats: PlayerStats;
  onClose: () => void;
}

export const StatsModal: React.FC<StatsModalProps> = ({ stats, onClose }) => {
  const topTopics = Object.values(stats.topicStats)
    .sort((a, b) => b.plays - a.plays || b.bestScore - a.bestScore)
    .slice(0, 5);

  return (
    <ModalShell
      title="Estadísticas"
      subtitle="Historial guardado localmente en tu navegador · Sin registro requerido"
      onClose={onClose}
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label="Partidas jugadas" value={String(stats.gamesPlayed)} />
        <StatTile label="Cimas clásicas" value={String(stats.gamesCompleted)} />
        <StatTile label="Mejor puntuación" value={String(stats.bestScore)} />
        <StatTile label="Promedio" value={String(stats.averageScore)} />
        <StatTile label="Porcentaje éxito" value={`${stats.successRate}%`} />
        <StatTile label="Mejor racha" value={String(stats.bestStreak)} />
        <StatTile
          label="Récord clásico"
          value={`${stats.maxLevelRecord}/7`}
        />
        <StatTile
          label="Aciertos totales"
          value={String(stats.totalQuestionsCorrect)}
        />
      </div>

      {/* Dedicated Modo Infinito Stats Strip */}
      <div className="mt-5">
        <h3 className="flex items-center gap-2 font-pixel-title text-xs text-[#C9ADF0] px-text-shadow">
          <PixelIcon name="infinity" size={16} />
          MODO INFINITO
        </h3>
        <div className="mt-2.5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatTile
            label="Partidas ∞"
            value={String(stats.infiniteGamesPlayed)}
          />
          <StatTile
            label="Piso récord"
            value={
              stats.infiniteBestFloor > 0
                ? `P${stats.infiniteBestFloor}`
                : '—'
            }
          />
          <StatTile
            label="Mejor puntaje ∞"
            value={String(stats.infiniteBestScore)}
          />
          <StatTile
            label="Pisos superados"
            value={String(stats.infiniteTotalFloorsCleared)}
          />
        </div>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2">
        <div>
          <h3 className="font-pixel-title text-xs text-[#77D8D5] px-text-shadow">
            TEMÁTICAS MÁS JUGADAS
          </h3>
          {topTopics.length === 0 ? (
            <p className="mt-2.5 font-pixel-body text-sm text-[#C4D0E5]">
              Completa tu primera partida para ver tus temáticas favoritas.
            </p>
          ) : (
            <ul className="mt-2.5 space-y-2">
              {topTopics.map((item) => (
                <li
                  key={item.topicId}
                  className="rpg-inset flex items-center justify-between gap-2 px-3 py-2 text-sm"
                >
                  <span className="flex items-center gap-2 font-pixel-body font-bold text-[#F2E8D5] truncate">
                    <TopicPixelIcon topicId={item.topicId} size={18} />
                    <span className="truncate">{item.topicName}</span>
                  </span>
                  <span className="font-pixel-hud text-lg leading-none text-[#F0C66A] shrink-0">
                    {item.plays}× · {item.bestScore} PTS
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <h3 className="font-pixel-title text-xs text-[#77D8D5] px-text-shadow">
            ÚLTIMAS PARTIDAS
          </h3>
          {stats.recentMatches.length === 0 ? (
            <p className="mt-2.5 font-pixel-body text-sm text-[#C4D0E5]">
              Aún no hay partidas registradas.
            </p>
          ) : (
            <ul className="mt-2.5 space-y-2">
              {stats.recentMatches.slice(0, 5).map((match, idx) => (
                <li
                  key={`${match.playedAt}-${idx}`}
                  className="rpg-inset flex items-center justify-between gap-2 px-3 py-2 text-sm"
                >
                  <div className="min-w-0">
                    <span className="block truncate font-pixel-body font-bold text-[#FFFDF7]">
                      {match.topicName}
                    </span>
                    <span className="font-pixel-body text-xs sm:text-sm text-[#C4D0E5]">
                      {match.gameMode === 'infinite'
                        ? `Infinito · Piso ${match.maxLevelReached ?? match.correctCount}`
                        : `${match.rank} · ${match.correctCount}/7`}
                    </span>
                  </div>
                  <span className="font-pixel-hud text-xl leading-none text-[#77D8D5] shrink-0">
                    {match.score} PTS
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </ModalShell>
  );
};

const StatTile: React.FC<{ label: string; value: string }> = ({
  label,
  value,
}) => (
  <div className="rpg-inset p-3">
    <span className="block font-pixel-body text-xs sm:text-sm font-semibold text-[#C4D0E5]">
      {label}
    </span>
    <span className="mt-1 block font-pixel-hud text-2xl leading-none text-[#F0C66A]">
      {value}
    </span>
  </div>
);

/* ---------------- HOW TO PLAY MODAL ---------------- */

interface HowToPlayModalProps {
  onClose: () => void;
}

const STEPS = [
  {
    num: '01',
    title: 'Elige tu modalidad y temática',
    desc: 'Al pulsar JUGAR elige entre Torre Clásica (7 niveles) o Modo Infinito, y luego selecciona una franquicia o categoría.',
  },
  {
    num: '02',
    title: 'Asciende superando trampas',
    desc: 'En todos los modos los pisos 1–7 salen del banco curado (con trampa predictiva en el piso 7) y desde el piso 8 la IA forja preguntas adaptadas a tus respuestas previas.',
  },
  {
    num: '03',
    title: 'Responde con precisión',
    desc: 'Escribe una respuesta válida y confirma con Enter. El validador inteligente reconoce alias, apodos y variantes.',
  },
  {
    num: '04',
    title: 'No reutilices respuestas',
    desc: 'Toda entidad aceptada queda sellada para el resto de la partida. Si usaste «Naruto Uzumaki», ya no podrás usar «Naruto» en pisos superiores.',
  },
  {
    num: '05',
    title: 'Supera el reloj de 30 segundos',
    desc: 'Cuentas con 30 segundos por piso en todos los modos. Si fallas un intento puedes volver a probar mientras el reloj corre.',
  },
  {
    num: '06',
    title: 'Sobrevive a las trampas extremas',
    desc: 'A partir de la pregunta 7 solo hay preguntas específicas con 1 a 3 salidas libres, y desde el piso 11 se activan Trampas Extremas con un máximo de 2 respuestas posibles.',
  },
];

export const HowToPlayModal: React.FC<HowToPlayModalProps> = ({ onClose }) => {
  return (
    <ModalShell
      title="Cómo jugar"
      subtitle="Conocimiento de anime + memoria + estrategia"
      onClose={onClose}
    >
      <ol className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {STEPS.map((step) => (
          <li key={step.num} className="rpg-inset p-3.5">
            <span className="font-pixel-hud text-xl leading-none text-[#F0C66A]">
              PASO {step.num}
            </span>
            <h3 className="mt-1 font-pixel-body text-base font-bold text-[#FFFDF7]">
              {step.title}
            </h3>
            <p className="mt-1 font-pixel-body text-sm leading-relaxed text-[#C4D0E5]">
              {step.desc}
            </p>
          </li>
        ))}
      </ol>

      <div className="rpg-panel-gold mt-5 flex items-start gap-3 px-4 py-3 text-sm leading-relaxed text-[#F2E8D5]">
        <PixelIcon name="spark" size={18} />
        <p className="font-pixel-body">
          <strong className="text-[#F0C66A]">Consejo estratégico:</strong> En los
          primeros pisos no gastes automáticamente a los personajes más famosos
          (como Goku, Luffy o Naruto): en Modo Infinito la pagoda tomará justo las
          respuestas que gastaste para acorralarte en pisos superiores.
        </p>
      </div>
    </ModalShell>
  );
};

/* ---------------- SETTINGS MODAL ---------------- */

interface SettingsModalProps {
  settings: GameSettings;
  onUpdateSettings: (next: GameSettings) => void;
  onClearStats: () => void;
  onClose: () => void;
}

const PixelToggle: React.FC<{
  checked: boolean;
  onToggle: () => void;
  label: string;
}> = ({ checked, onToggle, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={onToggle}
    className={`rpg-btn h-9 min-w-[74px] px-3 font-pixel-body text-xs font-bold tracking-[0.12em] uppercase shrink-0 ${
      checked ? 'rpg-btn-cyan' : 'rpg-btn-slate text-[#C4D0E5]'
    }`}
  >
    {checked ? 'ON' : 'OFF'}
  </button>
);

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  onUpdateSettings,
  onClearStats,
  onClose,
}) => {
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetDone, setResetDone] = useState(false);

  return (
    <ModalShell
      title="Configuración"
      subtitle="Ajusta el sonido, las reglas de tiempo y los datos guardados"
      onClose={onClose}
    >
      <div className="space-y-4">
        {/* 8-bit Music Toggle + Volume Slider */}
        <div className="rpg-inset px-4 py-3.5 space-y-3.5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="font-pixel-body text-base font-bold text-[#FFFDF7]">
                Música 8-bit
              </p>
              <p className="mt-0.5 font-pixel-body text-sm leading-snug text-[#C4D0E5]">
                Melodía original chiptune de ANIME TOWER (The Tower Theme).
              </p>
            </div>
            <PixelToggle
              checked={settings.musicEnabled && !settings.masterMuted}
              label="Música 8-bit"
              onToggle={() => {
                const currentlyAudible =
                  settings.musicEnabled && !settings.masterMuted;
                onUpdateSettings({
                  ...settings,
                  musicEnabled: !currentlyAudible,
                  masterMuted: currentlyAudible ? settings.masterMuted : false,
                });
              }}
            />
          </div>

          <div className="border-t border-[#394D70]/70 pt-3">
            <div className="flex items-center justify-between">
              <label
                htmlFor="music-volume-slider"
                className="font-pixel-body text-sm sm:text-base font-bold text-[#F2E8D5]"
              >
                Volumen de música
              </label>
              <span className="font-pixel-hud text-2xl leading-none text-[#F0C66A]">
                {Math.round(settings.musicVolume * 100)}%
              </span>
            </div>
            <input
              id="music-volume-slider"
              type="range"
              min={0}
              max={100}
              step={5}
              value={Math.round(settings.musicVolume * 100)}
              onChange={(e) => {
                const nextVol = Number(e.target.value) / 100;
                onUpdateSettings({
                  ...settings,
                  musicVolume: nextVol,
                  musicEnabled: nextVol > 0 ? true : settings.musicEnabled,
                  masterMuted: nextVol > 0 ? false : settings.masterMuted,
                });
              }}
              className="mt-2 w-full accent-[#F0C66A]"
            />
            {settings.masterMuted && (
              <p className="mt-1.5 font-pixel-body text-xs text-[#F0C66A]">
                Silencio rápido activo en la barra superior. Activa música o efectos para restaurar el audio.
              </p>
            )}
          </div>
        </div>

        {/* Sound Effects Toggle */}
        <div className="rpg-inset flex items-center justify-between gap-4 px-4 py-3.5">
          <div>
            <p className="font-pixel-body text-base font-bold text-[#FFFDF7]">
              Efectos de sonido
            </p>
            <p className="mt-0.5 font-pixel-body text-sm leading-snug text-[#C4D0E5]">
              Sonidos retro al acertar, fallar, ascender y cuenta regresiva.
            </p>
          </div>
          <PixelToggle
            checked={settings.soundEnabled && !settings.masterMuted}
            label="Efectos de sonido"
            onToggle={() => {
              const currentlyAudible =
                settings.soundEnabled && !settings.masterMuted;
              onUpdateSettings({
                ...settings,
                soundEnabled: !currentlyAudible,
                masterMuted: currentlyAudible ? settings.masterMuted : false,
              });
            }}
          />
        </div>

        {/* Timeout Mode */}
        <div className="rpg-inset px-4 py-3.5">
          <p className="font-pixel-body text-base font-bold text-[#FFFDF7]">
            Al agotarse el tiempo (0s)
          </p>
          <p className="mt-0.5 font-pixel-body text-sm leading-snug text-[#C4D0E5]">
            Elige si el fallo por tiempo termina la partida al estilo Kabloom o te permite continuar al siguiente piso.
          </p>
          <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <button
              type="button"
              onClick={() =>
                onUpdateSettings({ ...settings, timeoutMode: 'end-run' })
              }
              className={`rpg-btn h-10 px-3 font-pixel-body text-sm font-bold ${
                settings.timeoutMode === 'end-run'
                  ? 'rpg-btn-cyan'
                  : 'rpg-btn-slate text-[#C4D0E5]'
              }`}
            >
              Terminar partida (Clásico)
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateSettings({ ...settings, timeoutMode: 'continue' })
              }
              className={`rpg-btn h-10 px-3 font-pixel-body text-sm font-bold ${
                settings.timeoutMode === 'continue'
                  ? 'rpg-btn-cyan'
                  : 'rpg-btn-slate text-[#C4D0E5]'
              }`}
            >
              Avanzar al siguiente nivel
            </button>
          </div>
        </div>

        {/* AI Question Generation Toggle */}
        <div className="rpg-inset flex items-center justify-between gap-4 px-4 py-3.5">
          <div>
            <p className="font-pixel-body text-base font-bold text-[#FFFDF7]">
              Generación dinámica de preguntas con IA
            </p>
            <p className="mt-0.5 font-pixel-body text-sm leading-snug text-[#C4D0E5]">
              Genera preguntas adaptativas con IA a partir del piso 8 según tus respuestas (los pisos 1–7 siempre usan el banco local).
            </p>
          </div>
          <PixelToggle
            checked={settings.useAiGeneration}
            label="Generación dinámica de preguntas con IA"
            onToggle={() =>
              onUpdateSettings({
                ...settings,
                useAiGeneration: !settings.useAiGeneration,
              })
            }
          />
        </div>

        {/* AI Confidence Threshold */}
        <div className="rpg-inset px-4 py-3.5">
          <div className="flex items-center justify-between">
            <label
              htmlFor="confidence-slider"
              className="font-pixel-body text-base font-bold text-[#FFFDF7]"
            >
              Umbral de exigencia del validador IA
            </label>
            <span className="font-pixel-hud text-2xl leading-none text-[#77D8D5]">
              {Math.round(settings.confidenceThreshold * 100)}%
            </span>
          </div>
          <input
            id="confidence-slider"
            type="range"
            min={60}
            max={90}
            step={2}
            value={Math.round(settings.confidenceThreshold * 100)}
            onChange={(e) =>
              onUpdateSettings({
                ...settings,
                confidenceThreshold: Number(e.target.value) / 100,
              })
            }
            className="mt-2.5 w-full accent-[#F0C66A]"
          />
          <p className="mt-1 font-pixel-body text-sm leading-snug text-[#C4D0E5]">
            Un umbral más alto exige mayor certeza y activa doble comprobación en casos dudosos.
          </p>
        </div>

        {/* Reset Stats with Confirmation */}
        <div className="rpg-panel-coral px-4 py-3.5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-pixel-body text-base font-bold text-[#F2E8D5]">
                Borrar estadísticas guardadas
              </p>
              <p className="font-pixel-body text-xs sm:text-sm text-[#F2ACA6]">
                Elimina partidas jugadas, récords y el historial local de preguntas.
              </p>
            </div>

            {!confirmReset ? (
              <button
                type="button"
                onClick={() => {
                  setConfirmReset(true);
                  setResetDone(false);
                }}
                className="rpg-btn rpg-btn-danger h-10 px-4 font-pixel-body text-sm font-bold shrink-0"
              >
                <PixelIcon name="trash" size={16} />
                Borrar estadísticas
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClearStats();
                    setConfirmReset(false);
                    setResetDone(true);
                  }}
                  className="rpg-btn rpg-btn-danger h-10 px-3.5 font-pixel-body text-sm font-bold"
                >
                  Confirmar borrado
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="rpg-btn rpg-btn-slate h-10 px-3 font-pixel-body text-sm font-bold"
                >
                  Cancelar
                </button>
              </div>
            )}
          </div>
          {resetDone && (
            <p className="mt-2 font-pixel-body text-sm font-bold text-[#7FB5A4]">
              Las estadísticas locales han sido restablecidas a cero.
            </p>
          )}
        </div>
      </div>
    </ModalShell>
  );
};
