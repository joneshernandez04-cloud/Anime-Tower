import React, { useMemo, useState } from 'react';
import {
  AVATAR_CATALOG,
  type AvatarAnimationName,
} from '../game/avatarCatalog';
import { ALL_TOPICS, getTopicById } from '../game/catalog';
import { SURVIVAL_SEAT_META } from '../game/survivalEngine';
import { PixelIcon } from '../pixel/PixelIcons';
import { AvatarPortrait } from './AvatarSprite';
import { TowerCinematicIntro } from './tower/TowerCinematicIntro';
import { TowerScene, type TowerSceneParticipant } from './tower/TowerScene';

export interface DevAvatarPreviewModalProps {
  onClose: () => void;
}

/**
 * DEV-ONLY Avatar & Tower Sandbox (Fase 2.5 — strictly mounted only under `import.meta.env.DEV`).
 * - Allows inspecting all characters in `AVATAR_CATALOG` across all 36 towers, 1–4 lanes,
 *   3s thematic cover + center-split opening, climbs, victory, and defeat.
 * - Strictly isolated: NEVER unlocks avatars, NEVER modifies Fragmentos de Torre,
 *   NEVER alters localStorage/PostgreSQL ownership, accounts, or real match rules.
 */
export const DevAvatarPreviewModal: React.FC<DevAvatarPreviewModalProps> = ({
  onClose,
}) => {
  const [topicId, setTopicId] = useState<string>('naruto');
  const [mode, setMode] = useState<'classic' | 'infinite'>('classic');
  const [laneCount, setLaneCount] = useState<1 | 2 | 3 | 4>(2);
  const [laneAvatars, setLaneAvatars] = useState<[string, string, string, string]>([
    'luffy_strawhat',
    'naruto_uzumaki',
    'goku_saiyan',
    'zoro_santoryu',
  ]);
  const [floor, setFloor] = useState<number>(1);
  const [climbingFrom, setClimbingFrom] = useState<number | null>(null);
  const [climbTrigger, setClimbTrigger] = useState<number>(0);
  const [animMode, setAnimMode] = useState<'normal' | 'victory' | 'defeat'>('normal');
  const [playingIntro, setPlayingIntro] = useState<boolean>(false);

  const topic = useMemo(
    () => getTopicById(topicId) ?? ALL_TOPICS[0],
    [topicId]
  );

  const maxFloor = mode === 'classic' ? 7 : 35;

  const participants: TowerSceneParticipant[] = useMemo(
    () =>
      Array.from({ length: laneCount }, (_, idx) => {
        const seat = SURVIVAL_SEAT_META[idx as 0 | 1 | 2 | 3];
        const avatarDef =
          AVATAR_CATALOG.find((a) => a.id === laneAvatars[idx]) ??
          AVATAR_CATALOG[0];
        const animOverride: AvatarAnimationName | undefined =
          animMode === 'victory'
            ? 'victory'
            : animMode === 'defeat'
              ? 'defeat'
              : undefined;
        return {
          id: `dev-p-${idx + 1}`,
          name: avatarDef.name.split(' ')[0],
          avatarId: avatarDef.id,
          floor,
          ascendingFromFloor: climbingFrom,
          ascentTriggerKey: climbTrigger,
          eliminated: animMode === 'defeat',
          animationOverride: animOverride,
          isLocal: idx === 0,
          accentHex: seat.borderHex,
        };
      }),
    [laneCount, laneAvatars, floor, climbingFrom, climbTrigger, animMode]
  );

  const handleTriggerClimb = () => {
    const nextFloor = floor >= maxFloor ? 2 : floor + 1;
    const originFloor = nextFloor - 1;
    setAnimMode('normal');
    setFloor(nextFloor);
    setClimbingFrom(originFloor);
    setClimbTrigger((n) => n + 1);
    window.setTimeout(() => {
      setClimbingFrom(null);
    }, 1250);
  };

  return (
    <div
      data-testid="dev-avatar-preview-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Laboratorio DEV de Avatares y Torres"
      className="fixed inset-0 z-50 flex flex-col bg-[#080B16]/95 text-[#F2E8D5]"
    >
      {/* Top Dev Toolbar */}
      <header className="relative z-20 flex flex-wrap items-center justify-between gap-2 border-b-4 border-[#080B16] bg-[#151B32] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="border-2 border-[#F0C66A] bg-[#302412] px-2 py-0.5 font-pixel-hud text-sm text-[#F0C66A]">
            SOLO DEV · SIN IMPACTO EN ECONOMÍA
          </span>
          <select
            aria-label="Temática de torre"
            value={topicId}
            onChange={(e) => {
              setTopicId(e.target.value);
              setPlayingIntro(false);
            }}
            className="rpg-input h-9 px-2 font-pixel-body text-xs font-bold"
          >
            {ALL_TOPICS.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.id === 'naruto' || t.id === 'one-piece' ? 'Diorama V2' : 'Compat'})
              </option>
            ))}
          </select>

          <select
            aria-label="Modo de torre"
            value={mode}
            onChange={(e) => {
              const next = e.target.value as 'classic' | 'infinite';
              setMode(next);
              setFloor(1);
              setClimbingFrom(null);
            }}
            className="rpg-input h-9 px-2 font-pixel-body text-xs font-bold"
          >
            <option value="classic">Clásico (7 Pisos)</option>
            <option value="infinite">Infinito (Ventana 30+)</option>
          </select>

          <div className="inline-flex items-center gap-1">
            {([1, 2, 3, 4] as const).map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setLaneCount(n)}
                className={`rpg-btn h-9 px-2.5 font-pixel-hud text-sm ${
                  laneCount === n ? 'rpg-btn-gold' : 'rpg-btn-slate'
                }`}
              >
                {n}J
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="dev-preview-intro-btn"
            onClick={() => setPlayingIntro(true)}
            className="rpg-btn rpg-btn-cyan h-9 px-3 font-pixel-hud text-sm"
          >
            Portada 3s + Apertura
          </button>
          <button
            type="button"
            data-testid="dev-preview-climb-btn"
            onClick={handleTriggerClimb}
            className="rpg-btn rpg-btn-gold h-9 px-3 font-pixel-hud text-sm"
          >
            Ascender (P{floor})
          </button>
          <button
            type="button"
            onClick={() => setAnimMode('normal')}
            className={`rpg-btn h-9 px-2.5 font-pixel-hud text-sm ${
              animMode === 'normal' ? 'rpg-btn-primary' : 'rpg-btn-slate'
            }`}
          >
            Idle
          </button>
          <button
            type="button"
            onClick={() => setAnimMode('victory')}
            className={`rpg-btn h-9 px-2.5 font-pixel-hud text-sm ${
              animMode === 'victory' ? 'rpg-btn-emerald' : 'rpg-btn-slate'
            }`}
          >
            Victoria
          </button>
          <button
            type="button"
            onClick={() => setAnimMode('defeat')}
            className={`rpg-btn h-9 px-2.5 font-pixel-hud text-sm ${
              animMode === 'defeat' ? 'rpg-btn-red' : 'rpg-btn-slate'
            }`}
          >
            Derrota
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rpg-btn rpg-btn-slate h-9 px-3 font-pixel-hud text-sm"
          >
            <PixelIcon name="cross" size={14} />
            Cerrar
          </button>
        </div>
      </header>

      {/* Per-lane Avatar Selector Bar */}
      <div className="relative z-20 flex flex-wrap items-center gap-3 border-b-2 border-[#232D45] bg-[#101426] px-4 py-2">
        {Array.from({ length: laneCount }, (_, idx) => (
          <div key={idx} className="flex items-center gap-1.5">
            <span className="font-pixel-hud text-sm text-[#F0C66A]">
              J{idx + 1}:
            </span>
            <div className="flex items-center gap-1">
              {AVATAR_CATALOG.map((a) => {
                const active = laneAvatars[idx] === a.id;
                return (
                  <button
                    key={a.id}
                    type="button"
                    title={a.name}
                    onClick={() => {
                      const next: [string, string, string, string] = [
                        ...laneAvatars,
                      ];
                      next[idx] = a.id;
                      setLaneAvatars(next);
                    }}
                    className={`border p-0.5 cursor-pointer ${
                      active
                        ? 'border-[#F0C66A] bg-[#243056]'
                        : 'border-[#394D70] bg-[#0B0F1E] opacity-70 hover:opacity-100'
                    }`}
                  >
                    <AvatarPortrait avatarId={a.id} size={22} alt={a.name} />
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Live Preview Stage */}
      <div className="relative flex-1 overflow-hidden">
        {playingIntro ? (
          <TowerCinematicIntro
            topicId={topic.id}
            topic={topic}
            mode={mode}
            modeLabel={`Preview DEV · ${laneCount} Jug.`}
            participants={participants.map((p) => ({
              ...p,
              floor: 1,
              ascendingFromFloor: null,
              eliminated: false,
              animationOverride: undefined,
            }))}
            onComplete={() => setPlayingIntro(false)}
          />
        ) : (
          <TowerScene
            topicId={topic.id}
            mode={mode}
            participants={participants}
            focusFloor={floor}
            cameraMode="zoom"
            layout="stage"
            showBackdrop
            testId="dev-preview-tower-scene"
          />
        )}
      </div>
    </div>
  );
};
