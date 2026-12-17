import React, { useEffect, useMemo, useState } from 'react';
import { getTowerSceneConfig } from '../game/towerSceneRegistry';
import { PixelIcon } from '../pixel/PixelIcons';
import { PixelSceneBackdrop } from '../pixel/PixelSceneBackdrop';
import { TowerScene } from './tower/TowerScene';

interface DevStageLabModalProps {
  onClose: () => void;
}

type BackdropOptionId = 'menu-title' | 'konoha-current' | 'sunny-current';
type TowerOptionId =
  | 'scene-konoha'
  | 'scene-anime'
  | 'scene-sunny'
  | 'pilot-konoha-png';
type AmbientTintId = 'none' | 'twilight' | 'warm' | 'ocean';

interface StageLabConfig {
  backdropId: BackdropOptionId;
  towerId: TowerOptionId;
  offsetY: number;
  scale: number;
  contactShadow: number;
  bottomMist: number;
  ambientBrightness: number;
  ambientTint: AmbientTintId;
  foregroundParticles: boolean;
}

const DEFAULT_LAB_CONFIG: StageLabConfig = {
  backdropId: 'konoha-current',
  towerId: 'scene-konoha',
  offsetY: 0,
  scale: 1,
  contactShadow: 0.55,
  bottomMist: 0.3,
  ambientBrightness: 1,
  ambientTint: 'none',
  foregroundParticles: true,
};

const TINT_OVERLAYS: Record<AmbientTintId, string> = {
  none: 'transparent',
  twilight: 'rgba(22, 34, 78, 0.24)',
  warm: 'rgba(92, 48, 18, 0.20)',
  ocean: 'rgba(14, 62, 86, 0.22)',
};

const FG_PARTICLES = Array.from({ length: 18 }, (_, i) => ({
  id: i,
  leftPct: (i * 17 + 7) % 94,
  topPct: (i * 23 + 11) % 86,
  size: i % 3 === 0 ? 5 : 3,
  color: i % 2 === 0 ? '#F6B96D' : '#8AD8FF',
  delayMs: (i * 240) % 2400,
}));

export const DevStageLabModal: React.FC<DevStageLabModalProps> = ({ onClose }) => {
  const [config, setConfig] = useState<StageLabConfig>(DEFAULT_LAB_CONFIG);
  const [copied, setCopied] = useState(false);

  const konohaConfig = useMemo(() => getTowerSceneConfig('naruto'), []);
  const sunnyConfig = useMemo(() => getTowerSceneConfig('one-piece'), []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const backdropSrc =
    config.backdropId === 'konoha-current'
      ? konohaConfig.assets?.backdropUrl
      : config.backdropId === 'sunny-current'
        ? sunnyConfig.assets?.backdropUrl
        : null;

  const sceneTopicId =
    config.towerId === 'scene-konoha'
      ? 'naruto'
      : config.towerId === 'scene-sunny'
        ? 'one-piece'
        : 'cultura-general';

  const handleCopyConfig = async () => {
    const payload = JSON.stringify(config, null, 2);
    try {
      await navigator.clipboard.writeText(payload);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Laboratorio visual de escenarios"
      className="fixed inset-0 z-[95] flex flex-col bg-[#080B16]/95 text-[#FFFDF7] lg:flex-row"
    >
      {/* Live Stage Viewport */}
      <div className="relative flex-1 overflow-hidden border-b-2 border-[#2A355A] bg-[#0B0E1A] lg:border-b-0 lg:border-r-2">
        {/* Layer 0: Backdrop */}
        <div
          className="pointer-events-none absolute inset-0 z-0"
          style={{
            filter: `brightness(${config.ambientBrightness})`,
          }}
        >
          {backdropSrc ? (
            <img
              src={backdropSrc}
              alt=""
              className="pixel-art h-full w-full object-cover object-bottom"
            />
          ) : (
            <PixelSceneBackdrop variant="title" positioning="absolute" dimLevel="light" />
          )}
          {config.ambientTint !== 'none' && (
            <div
              aria-hidden="true"
              className="absolute inset-0"
              style={{ backgroundColor: TINT_OVERLAYS[config.ambientTint] }}
            />
          )}
        </div>

        {/* Layer 1: Contact shadow + Tower */}
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <div
            className="relative flex h-full w-full items-center justify-center"
            style={{
              transform: `translateY(${config.offsetY}px) scale(${config.scale})`,
              transformOrigin: '50% 65%',
            }}
          >
            {config.contactShadow > 0 && (
              <div
                aria-hidden="true"
                className="absolute bottom-[10%] left-1/2 h-9 w-[280px] -translate-x-1/2 rounded-full blur-md"
                style={{
                  background: `radial-gradient(ellipse at center, rgba(6,8,16,${config.contactShadow}) 0%, rgba(6,8,16,0) 72%)`,
                }}
              />
            )}

            {config.towerId === 'pilot-konoha-png' ? (
              <img
                src="/dev-stage-lab/konoha_tower_pilot.png"
                alt="Torre piloto Konoha"
                className="pixel-art relative z-10 h-[76%] w-auto max-w-[340px] object-contain"
                style={{ imageRendering: 'pixelated' }}
              />
            ) : (
              <div className="relative z-10 h-full w-full">
                <TowerScene
                  topicId={sceneTopicId}
                  mode="classic"
                  participants={[]}
                  focusFloor={2}
                  cameraMode="full"
                  layout="stage"
                  showBackdrop={false}
                />
              </div>
            )}
          </div>
        </div>

        {/* Layer 2: Bottom mist */}
        {config.bottomMist > 0 && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-[28%]"
            style={{
              background: `linear-gradient(to top, rgba(11,15,30,${config.bottomMist}) 0%, rgba(11,15,30,0) 100%)`,
            }}
          />
        )}

        {/* Layer 3: Foreground particles */}
        {config.foregroundParticles && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-30 overflow-hidden"
          >
            {FG_PARTICLES.map((p) => (
              <span
                key={p.id}
                className="animate-px-float absolute block opacity-75"
                style={{
                  left: `${p.leftPct}%`,
                  top: `${p.topPct}%`,
                  width: `${p.size}px`,
                  height: `${p.size}px`,
                  backgroundColor: p.color,
                  animationDelay: `${p.delayMs}ms`,
                }}
              />
            ))}
          </div>
        )}

        {/* Top-left lab badge */}
        <div className="absolute left-3 top-3 z-40 border border-[#F0C66A]/60 bg-[#101426]/90 px-2.5 py-1 font-pixel-hud text-[11px] tracking-wider text-[#F0C66A]">
          DEV · STAGE LAB
        </div>
      </div>

      {/* Controls Sidebar */}
      <aside className="flex w-full shrink-0 flex-col gap-3 overflow-y-auto bg-[#101426] p-4 lg:w-[340px]">
        <div className="flex items-center justify-between border-b border-[#253052] pb-2.5">
          <h2 className="font-pixel-title text-sm text-[#F0C66A]">
            LABORATORIO DE ESCENARIOS
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar laboratorio"
            className="border border-[#384673] bg-[#18203B] p-1.5 text-[#C4D0E5] hover:border-[#F0C66A] hover:text-[#FFFDF7]"
          >
            <PixelIcon name="cross" size={14} />
          </button>
        </div>

        {/* Backdrop selector */}
        <label className="flex flex-col gap-1">
          <span className="font-pixel-hud text-[11px] uppercase tracking-wider text-[#9FB0CE]">
            Fondo de mapa
          </span>
          <select
            value={config.backdropId}
            onChange={(e) =>
              setConfig((prev) => ({
                ...prev,
                backdropId: e.target.value as BackdropOptionId,
              }))
            }
            className="border border-[#33416B] bg-[#161D35] px-2.5 py-2 font-pixel-body text-xs text-[#FFFDF7]"
          >
            <option value="konoha-current">Konoha (Actual · 1344×756)</option>
            <option value="menu-title">Torre Principal (Menú)</option>
            <option value="sunny-current">One Piece (Actual · 480×270)</option>
          </select>
        </label>

        {/* Tower selector */}
        <label className="flex flex-col gap-1">
          <span className="font-pixel-hud text-[11px] uppercase tracking-wider text-[#9FB0CE]">
            Torre
          </span>
          <select
            value={config.towerId}
            onChange={(e) =>
              setConfig((prev) => ({
                ...prev,
                towerId: e.target.value as TowerOptionId,
              }))
            }
            className="border border-[#33416B] bg-[#161D35] px-2.5 py-2 font-pixel-body text-xs text-[#FFFDF7]"
          >
            <option value="scene-konoha">Konoha (TowerScene actual)</option>
            <option value="pilot-konoha-png">Piloto · Torre Konoha (PNG)</option>
            <option value="scene-anime">Anime Tower (TowerScene actual)</option>
            <option value="scene-sunny">One Piece (TowerScene actual)</option>
          </select>
        </label>

        {/* Sliders */}
        <div className="space-y-2.5 border-t border-[#253052] pt-2.5 font-pixel-body text-xs">
          <label className="block">
            <div className="flex justify-between text-[#C4D0E5]">
              <span>Posición vertical (offsetY)</span>
              <span className="tabular-nums text-[#F0C66A]">{config.offsetY}px</span>
            </div>
            <input
              type="range"
              min={-160}
              max={160}
              step={2}
              value={config.offsetY}
              onChange={(e) =>
                setConfig((prev) => ({ ...prev, offsetY: Number(e.target.value) }))
              }
              className="mt-1 w-full accent-[#F0C66A]"
            />
          </label>

          <label className="block">
            <div className="flex justify-between text-[#C4D0E5]">
              <span>Escala</span>
              <span className="tabular-nums text-[#F0C66A]">{config.scale.toFixed(2)}×</span>
            </div>
            <input
              type="range"
              min={0.6}
              max={1.4}
              step={0.02}
              value={config.scale}
              onChange={(e) =>
                setConfig((prev) => ({ ...prev, scale: Number(e.target.value) }))
              }
              className="mt-1 w-full accent-[#F0C66A]"
            />
          </label>

          <label className="block">
            <div className="flex justify-between text-[#C4D0E5]">
              <span>Sombra de contacto</span>
              <span className="tabular-nums text-[#F0C66A]">
                {Math.round(config.contactShadow * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={0.95}
              step={0.05}
              value={config.contactShadow}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  contactShadow: Number(e.target.value),
                }))
              }
              className="mt-1 w-full accent-[#F0C66A]"
            />
          </label>

          <label className="block">
            <div className="flex justify-between text-[#C4D0E5]">
              <span>Bruma inferior</span>
              <span className="tabular-nums text-[#F0C66A]">
                {Math.round(config.bottomMist * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={0.9}
              step={0.05}
              value={config.bottomMist}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  bottomMist: Number(e.target.value),
                }))
              }
              className="mt-1 w-full accent-[#F0C66A]"
            />
          </label>

          <label className="block">
            <div className="flex justify-between text-[#C4D0E5]">
              <span>Brillo ambiental</span>
              <span className="tabular-nums text-[#F0C66A]">
                {Math.round(config.ambientBrightness * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.6}
              max={1.3}
              step={0.05}
              value={config.ambientBrightness}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  ambientBrightness: Number(e.target.value),
                }))
              }
              className="mt-1 w-full accent-[#F0C66A]"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[#C4D0E5]">Tinte ambiental</span>
            <select
              value={config.ambientTint}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  ambientTint: e.target.value as AmbientTintId,
                }))
              }
              className="border border-[#33416B] bg-[#161D35] px-2.5 py-1.5 text-xs text-[#FFFDF7]"
            >
              <option value="none">Ninguno</option>
              <option value="twilight">Crepúsculo índigo</option>
              <option value="warm">Faroles cálidos</option>
              <option value="ocean">Brisa oceánica</option>
            </select>
          </label>

          <label className="flex cursor-pointer items-center justify-between pt-1 text-[#C4D0E5]">
            <span>Partículas en primer plano</span>
            <input
              type="checkbox"
              checked={config.foregroundParticles}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  foregroundParticles: e.target.checked,
                }))
              }
              className="h-4 w-4 accent-[#F0C66A]"
            />
          </label>
        </div>

        {/* Actions */}
        <div className="mt-auto flex gap-2 border-t border-[#253052] pt-3">
          <button
            type="button"
            onClick={() => setConfig(DEFAULT_LAB_CONFIG)}
            className="rpg-btn rpg-btn-slate flex-1 px-3 py-2 font-pixel-title text-[11px]"
          >
            Resetear
          </button>
          <button
            type="button"
            onClick={handleCopyConfig}
            className="rpg-btn rpg-btn-gold flex-1 px-3 py-2 font-pixel-title text-[11px]"
          >
            {copied ? '¡Copiado!' : 'Copiar config'}
          </button>
        </div>
      </aside>
    </div>
  );
};
