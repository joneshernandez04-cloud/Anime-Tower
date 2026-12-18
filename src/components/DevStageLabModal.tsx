import React, { useEffect, useMemo, useState } from 'react';
import { AVATAR_CATALOG, DEFAULT_AVATAR_ID } from '../game/avatarCatalog';
import {
  getKonohaWarehouseVariants,
  type TowerWarehouseVariant,
} from '../game/devTowerWarehouse';
import { getTowerSceneConfig } from '../game/towerSceneRegistry';
import { PixelIcon } from '../pixel/PixelIcons';

const DEV_QUARTET_AVATAR_IDS = [
  'goku_saiyan',
  'luffy_strawhat',
  'naruto_uzumaki',
  'zoro_santoryu',
];

interface DevStageLabModalProps {
  onClose: () => void;
  /** Launches the REAL Classic Mode (GamePlayScreen) with the selected DEV variant */
  onLaunchRealClassicMatch: (
    variant: TowerWarehouseVariant,
    avatarId?: string,
    simultaneousAvatarIds?: string[]
  ) => void;
  activeVariantId?: string | null;
  activeAvatarId?: string;
}

export const DevStageLabModal: React.FC<DevStageLabModalProps> = ({
  onClose,
  onLaunchRealClassicMatch,
  activeVariantId,
  activeAvatarId,
}) => {
  const variants = useMemo(() => getKonohaWarehouseVariants(), []);
  const konohaConfig = useMemo(() => getTowerSceneConfig('naruto'), []);
  const backdropUrl = konohaConfig.assets?.backdropUrl ?? '';

  const [selectedId, setSelectedId] = useState<string>(
    activeVariantId || 'konoha-master-ref'
  );
  const [selectedAvatarId, setSelectedAvatarId] = useState<string>(
    activeAvatarId || DEFAULT_AVATAR_ID
  );
  const [compareMode, setCompareMode] = useState<boolean>(false);
  const [compareLeftId, setCompareLeftId] = useState<string>('konoha-original');
  const [compareRightId, setCompareRightId] = useState<string>('konoha-master-ref');
  const [previewOriginalToggle, setPreviewOriginalToggle] = useState<boolean>(false);

  const selectedVariant: TowerWarehouseVariant =
    variants.find((v) => v.id === selectedId) ?? variants[0];
  const compareLeft: TowerWarehouseVariant =
    variants.find((v) => v.id === compareLeftId) ?? variants[0];
  const compareRight: TowerWarehouseVariant =
    variants.find((v) => v.id === compareRightId) ?? variants[1] ?? variants[0];

  const activePreviewVariant = previewOriginalToggle ? variants[0] : selectedVariant;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Almacén de Torres DEV"
      data-testid="dev-stage-lab-modal"
      className="fixed inset-0 z-[95] flex flex-col bg-[#080B16] text-[#FFFDF7]"
    >
      {/* Top Header */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#253052] bg-[#101426] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="border border-[#F0C66A]/70 bg-[#1B2240] px-2 py-0.5 font-pixel-hud text-[11px] tracking-wider text-[#F0C66A]">
            DEV · ISOLATED
          </span>
          <h2 className="font-pixel-title text-sm text-[#FFFDF7]">
            ALMACÉN DE TORRES · KONOHA
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <span className="hidden font-pixel-body text-xs text-[#9FB0CE] sm:inline">
            Seleccionada:{' '}
            <strong className="text-[#F0C66A]">{selectedVariant.shortLabel}</strong>
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar almacén"
            className="border border-[#384673] bg-[#18203B] p-1.5 text-[#C4D0E5] hover:border-[#F0C66A] hover:text-[#FFFDF7] cursor-pointer"
          >
            <PixelIcon name="cross" size={14} />
          </button>
        </div>
      </header>

      {/* Main Warehouse Body: Preview + Catalog */}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
        {/* Left: Preview or Side-by-Side Comparison over real konoha_backdrop */}
        <div className="relative flex min-h-[380px] flex-1 flex-col overflow-hidden border-b-2 border-[#253052] bg-[#0B0E1A] lg:min-h-0 lg:border-b-0 lg:border-r-2">
          <div className="z-20 flex flex-wrap items-center justify-between gap-2 border-b border-[#253052] bg-[#101426]/95 px-3 py-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="lab-toggle-compare"
                onClick={() => setCompareMode((c) => !c)}
                className={`px-2.5 py-1 font-pixel-hud text-[11px] cursor-pointer ${
                  compareMode
                    ? 'border border-[#77D8D5] bg-[#112A36] text-[#77D8D5]'
                    : 'border border-[#33416B] bg-[#17203B] text-[#C4D0E5]'
                }`}
              >
                {compareMode ? 'Vista simple' : 'Comparar 2 variantes'}
              </button>
              {!compareMode && !selectedVariant.isOriginal && (
                <button
                  type="button"
                  data-testid="lab-toggle-original"
                  onClick={() => setPreviewOriginalToggle((p) => !p)}
                  className="border border-[#F0C66A]/70 bg-[#2A2212] px-2.5 py-1 font-pixel-hud text-[11px] text-[#F0C66A] cursor-pointer"
                >
                  {previewOriginalToggle
                    ? `Ver ${selectedVariant.shortLabel}`
                    : 'Alternar con Original'}
                </button>
              )}
            </div>

            {compareMode && (
              <div className="flex flex-wrap items-center gap-2 font-pixel-body text-xs">
                <select
                  aria-label="Variante izquierda"
                  value={compareLeftId}
                  onChange={(e) => setCompareLeftId(e.target.value)}
                  className="border border-[#33416B] bg-[#161D35] px-2 py-1 text-xs text-[#FFFDF7]"
                >
                  {variants.map((v) => (
                    <option key={v.id} value={v.id}>
                      Izq: {v.shortLabel}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Variante derecha"
                  value={compareRightId}
                  onChange={(e) => setCompareRightId(e.target.value)}
                  className="border border-[#33416B] bg-[#161D35] px-2 py-1 text-xs text-[#FFFDF7]"
                >
                  {variants.map((v) => (
                    <option key={v.id} value={v.id}>
                      Der: {v.shortLabel}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {!compareMode ? (
            <div className="relative flex flex-1 items-center justify-center overflow-hidden">
              <img
                src={backdropUrl}
                alt=""
                className="pixel-art pointer-events-none absolute inset-0 h-full w-full object-cover object-bottom"
              />
              <div className="relative z-10 flex h-full items-end justify-center pb-5 pt-4">
                <img
                  src={activePreviewVariant.previewUrl}
                  alt={activePreviewVariant.label}
                  className="pixel-art h-full max-h-[620px] w-auto object-contain"
                  style={{ imageRendering: 'pixelated' }}
                />
              </div>
              <div className="absolute bottom-3 left-3 z-20 border border-[#384673] bg-[#101426]/90 px-2.5 py-1 font-pixel-hud text-[11px] text-[#FFFDF7]">
                {activePreviewVariant.label} ·{' '}
                <span
                  className={
                    activePreviewVariant.isOriginal ? 'text-[#8BE098]' : 'text-[#F0C66A]'
                  }
                >
                  {activePreviewVariant.isOriginal ? 'ORIGINAL PROTEGIDO' : 'EXPERIMENTAL'}
                </span>
              </div>
            </div>
          ) : (
            <div className="grid flex-1 grid-cols-1 divide-y-2 divide-[#253052] sm:grid-cols-2 sm:divide-x-2 sm:divide-y-0">
              {[compareLeft, compareRight].map((v, idx) => (
                <div
                  key={`${v.id}-${idx}`}
                  className="relative flex items-center justify-center overflow-hidden"
                >
                  <img
                    src={backdropUrl}
                    alt=""
                    className="pixel-art pointer-events-none absolute inset-0 h-full w-full object-cover object-bottom"
                  />
                  <div className="relative z-10 flex h-full items-end justify-center pb-5 pt-4">
                    <img
                      src={v.previewUrl}
                      alt={v.label}
                      className="pixel-art h-full max-h-[560px] w-auto object-contain"
                      style={{ imageRendering: 'pixelated' }}
                    />
                  </div>
                  <div className="absolute bottom-2 left-2 z-20 border border-[#384673] bg-[#101426]/90 px-2 py-0.5 font-pixel-hud text-[10px] text-[#FFFDF7]">
                    {v.shortLabel} ·{' '}
                    <span className={v.isOriginal ? 'text-[#8BE098]' : 'text-[#F0C66A]'}>
                      {v.isOriginal ? 'ORIGINAL' : 'EXPERIMENTAL'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right: Warehouse Selector & Launch Real Classic Match */}
        <aside className="flex w-full shrink-0 flex-col gap-3 overflow-y-auto bg-[#101426] p-4 lg:w-[360px]">
          <div>
            <p className="font-pixel-body text-xs text-[#9FB0CE]">
              Selector y comparador aislado en DEV. Al iniciar partida se ejecuta el{' '}
              <strong className="text-[#FFFDF7]">Modo Clásico real</strong> (`GamePlayScreen` +
              `TowerCinematicIntro` + `TowerScene` con cámara unificada), sin guardar estadísticas
              ni recompensas.
            </p>
          </div>

          <div className="space-y-2">
            {variants.map((variant) => {
              const isSelected = variant.id === selectedVariant.id;
              return (
                <button
                  key={variant.id}
                  type="button"
                  data-testid={`warehouse-card-${variant.id}`}
                  onClick={() => {
                    setSelectedId(variant.id);
                    setPreviewOriginalToggle(false);
                  }}
                  className={`flex w-full items-center gap-3 border p-2 text-left transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-[#F0C66A] bg-[#1D2542]'
                      : 'border-[#2A355A] bg-[#141B32] hover:border-[#4A5E96]'
                  }`}
                >
                  <div className="relative flex h-20 w-12 shrink-0 items-center justify-center overflow-hidden border border-[#253052] bg-[#0B0E1A]">
                    <img
                      src={variant.previewUrl}
                      alt={variant.shortLabel}
                      className="pixel-art h-full w-auto object-contain"
                      style={{ imageRendering: 'pixelated' }}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate font-pixel-title text-[11px] text-[#FFFDF7]">
                        {variant.shortLabel}
                      </span>
                      <span
                        className={`shrink-0 px-1.5 py-0.5 font-pixel-hud text-[9px] ${
                          variant.isOriginal
                            ? 'border border-[#8BE098]/60 bg-[#122D21] text-[#8BE098]'
                            : 'border border-[#F0C66A]/60 bg-[#2B2210] text-[#F0C66A]'
                        }`}
                      >
                        {variant.isOriginal ? 'ORIGINAL' : 'EXP'}
                      </span>
                    </div>
                    <p className="mt-0.5 font-pixel-body text-[11px] leading-snug text-[#B8C6E0]">
                      {variant.description}
                    </p>
                    <span className="font-pixel-hud text-[10px] text-[#7B8FB2]">
                      {variant.dimensions}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="mt-auto space-y-2.5 border-t border-[#253052] pt-3">
            <label className="flex flex-col gap-1">
              <span className="font-pixel-hud text-[10px] uppercase tracking-wider text-[#9FB0CE]">
                Personaje (DEV · Todos desbloqueados)
              </span>
              <select
                data-testid="lab-avatar-select"
                value={selectedAvatarId}
                onChange={(e) => setSelectedAvatarId(e.target.value)}
                className="border border-[#33416B] bg-[#161D35] px-2.5 py-1.5 font-pixel-body text-xs text-[#FFFDF7]"
              >
                {AVATAR_CATALOG.map((av) => (
                  <option key={av.id} value={av.id}>
                    {av.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              data-testid="lab-launch-real-classic-btn"
              onClick={() => onLaunchRealClassicMatch(selectedVariant, selectedAvatarId)}
              className="rpg-btn rpg-btn-gold w-full px-3 py-2.5 font-pixel-title text-xs"
            >
              JUGAR MODO CLÁSICO REAL
            </button>
            <button
              type="button"
              data-testid="lab-launch-quartet-btn"
              onClick={() =>
                onLaunchRealClassicMatch(
                  selectedVariant,
                  DEV_QUARTET_AVATAR_IDS[0],
                  DEV_QUARTET_AVATAR_IDS
                )
              }
              className="rpg-btn rpg-btn-slate w-full px-3 py-2 font-pixel-hud text-[10px] tracking-wide"
            >
              PROBAR 4 SIMULTÁNEOS (GOKU · LUFFY · NARUTO · ZORO)
            </button>
            <p className="text-center font-pixel-hud text-[10px] text-[#7B8FB2]">
              Temática: Naruto · 7 pisos · Cámara unificada DEV
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
};
