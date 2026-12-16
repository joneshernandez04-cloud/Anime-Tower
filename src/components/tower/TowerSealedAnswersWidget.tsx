import React, { useEffect, useMemo, useState } from 'react';
import { PixelIcon } from '../../pixel/PixelIcons';

export interface SealedAnswerItem {
  key: string;
  canonicalName: string;
  floor?: number;
  tagLabel?: string;
  tagColorHex?: string;
}

export interface TowerSealedAnswersWidgetProps {
  items: readonly SealedAnswerItem[];
  /** Desktop = right-aligned full panel; Mobile = compact "Selladas · N" toggle + drawer */
  variant: 'desktop' | 'mobile';
  /** Auto-collapses mobile drawer when virtual keyboard opens so input keeps full priority */
  isKeyboardOpen?: boolean;
  emptyLabel?: string;
  /** Changing token triggers a brief visual pulse when a newly sealed answer arrives */
  pulseToken?: string | number | null;
}

/**
 * Shared RESPUESTAS SELLADAS component (Fases 9.2, 9.3, 10.4):
 * - Deduplicates repeated aliases cleanly by canonical name.
 * - Desktop: right-aligned ledger panel.
 * - Mobile: compact "Selladas · N" toggle button + collapsible surface that yields to the virtual keyboard.
 */
export const TowerSealedAnswersWidget: React.FC<TowerSealedAnswersWidgetProps> = ({
  items,
  variant,
  isKeyboardOpen = false,
  emptyLabel = 'Aún no hay respuestas selladas.',
  pulseToken = null,
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isPulsing, setIsPulsing] = useState(false);

  useEffect(() => {
    if (pulseToken === null || pulseToken === undefined) return;
    setIsPulsing(true);
    const timer = window.setTimeout(() => setIsPulsing(false), 380);
    return () => window.clearTimeout(timer);
  }, [pulseToken]);

  // Auto-collapse mobile drawer when virtual keyboard opens (Fase 10.4)
  useEffect(() => {
    if (isKeyboardOpen && mobileOpen) {
      setMobileOpen(false);
    }
  }, [isKeyboardOpen, mobileOpen]);

  // Deduplicate by normalized canonicalName (preserve first canonical capitalization, display newest first)
  const uniqueItems = useMemo(() => {
    const seen = new Set<string>();
    const out: SealedAnswerItem[] = [];
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      const norm = item.canonicalName
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      if (!norm || seen.has(norm)) continue;
      seen.add(norm);
      out.push(item);
    }
    return out.reverse();
  }, [items]);

  if (variant === 'mobile') {
    return (
      <div className="relative" data-testid="tower-mobile-sealed-widget">
        <button
          type="button"
          data-testid="tower-mobile-sealed-toggle"
          disabled={isKeyboardOpen}
          onClick={() => setMobileOpen((v) => !v)}
          aria-expanded={mobileOpen && !isKeyboardOpen}
          className={`rpg-btn rpg-btn-slate px-2 py-0.5 font-pixel-hud text-xs transition-all duration-200 disabled:opacity-60 ${
            isPulsing ? 'ring-2 ring-[#F0C66A] scale-105' : ''
          }`}
        >
          <PixelIcon name="lock" size={12} />
          Selladas · {uniqueItems.length}
        </button>

        {mobileOpen && !isKeyboardOpen && (
          <div
            data-testid="tower-mobile-sealed-drawer"
            className="rpg-panel-dark absolute right-0 top-full z-40 mt-1.5 w-[260px] max-w-[82vw] p-2.5 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[#394D70] pb-1.5">
              <span className="font-pixel-title text-[10px] text-[#F0C66A]">
                RESPUESTAS SELLADAS ({uniqueItems.length})
              </span>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Cerrar respuestas selladas"
                className="inline-flex items-center justify-center p-0.5 text-[#AEBAD0] hover:text-[#FFFDF7]"
              >
                <PixelIcon name="cross" size={12} />
              </button>
            </div>
            {uniqueItems.length === 0 ? (
              <p className="mt-2 font-pixel-body text-xs text-[#AEBAD0]">{emptyLabel}</p>
            ) : (
              <ul className="mt-1.5 max-h-[136px] space-y-1 overflow-y-auto pr-0.5">
                {uniqueItems.map((item) => (
                  <li
                    key={item.key}
                    className="rpg-inset flex items-center justify-between gap-2 px-2 py-1 text-xs"
                  >
                    <span className="flex min-w-0 items-center gap-1 font-pixel-body text-[#F2E8D5]">
                      {item.floor != null && (
                        <strong className="shrink-0 font-pixel-hud text-[#C9ADF0]">
                          P{item.floor}
                        </strong>
                      )}
                      {item.tagLabel && (
                        <span
                          className="shrink-0 border border-[#080B16] px-1 font-pixel-hud text-[9px] text-[#101426]"
                          style={{ backgroundColor: item.tagColorHex ?? '#77D8D5' }}
                        >
                          {item.tagLabel}
                        </span>
                      )}
                      <span className="truncate">{item.canonicalName}</span>
                    </span>
                    <PixelIcon name="lock" size={11} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <aside
      data-testid="tower-desktop-sealed-panel"
      data-pulsing={isPulsing ? 'true' : 'false'}
      aria-label="Respuestas selladas"
      className={`rpg-panel-dark flex w-full lg:w-[276px] shrink-0 flex-col p-4 transition-all duration-200 ${
        isPulsing ? 'ring-2 ring-[#F0C66A] border-[#F0C66A]' : ''
      }`}
    >
      <div className="flex items-center justify-between border-b-2 border-[#394D70] pb-2">
        <h2 className="font-pixel-title text-[11px] tracking-wider text-[#F0C66A] px-text-shadow">
          RESPUESTAS SELLADAS
        </h2>
        <span className="font-pixel-hud text-base text-[#77D8D5]">
          {uniqueItems.length}
        </span>
      </div>

      {uniqueItems.length === 0 ? (
        <p className="mt-3 font-pixel-body text-xs leading-relaxed text-[#AEBAD0]">
          {emptyLabel}
        </p>
      ) : (
        <ul className="mt-2.5 max-h-[192px] space-y-1.5 overflow-y-auto pr-1">
          {uniqueItems.map((item) => (
            <li
              key={item.key}
              className="rpg-inset flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs"
            >
              <div className="flex min-w-0 items-center gap-1.5">
                {item.floor != null && (
                  <span className="shrink-0 font-pixel-hud text-sm text-[#C9ADF0]">
                    P{item.floor}
                  </span>
                )}
                {item.tagLabel && (
                  <span
                    className="shrink-0 border border-[#080B16] px-1 font-pixel-hud text-[10px] text-[#101426]"
                    style={{ backgroundColor: item.tagColorHex ?? '#77D8D5' }}
                  >
                    {item.tagLabel}
                  </span>
                )}
                <span className="truncate font-pixel-body font-semibold text-[#F2E8D5]">
                  {item.canonicalName}
                </span>
              </div>
              <PixelIcon name="lock" size={13} />
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
};
