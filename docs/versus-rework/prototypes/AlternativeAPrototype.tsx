import React from 'react';
import { AvatarSprite } from '../../../src/components/AvatarSprite';
import { SURVIVAL_SEAT_META } from '../../../src/game/survivalEngine';
import { useIsDesktopLg } from '../../../src/hooks/useIsDesktopLg';
import { PixelIcon } from '../../../src/pixel/PixelIcons';
import { PixelSceneBackdrop } from '../../../src/pixel/PixelSceneBackdrop';
import { TopicPixelIcon } from '../../../src/pixel/TopicPixelIcons';
import {
  PROTOTYPE_PLAYERS,
  PROTOTYPE_SEALED_ITEMS,
  PrototypeAuthenticMultiTower,
} from './PrototypeSharedTower';

const TIMER_SEGMENTS = Array.from({ length: 30 }, (_, i) => i + 1);

function getBadgeMeta(status: 'accepted' | 'responding' | 'eliminated') {
  if (status === 'accepted') {
    return { label: 'ACEPTADA', cls: 'bg-[#2E8B57] text-[#FFFDF7]' };
  }
  if (status === 'eliminated') {
    return { label: 'ELIMINADO', cls: 'bg-[#B43D45] text-[#FFFDF7]' };
  }
  return { label: 'RESPONDIENDO', cls: 'bg-[#2563EB] text-[#FFFDF7]' };
}

/**
 * ALTERNATIVA A — Escena Heredada de Modo Infinito
 * Conserva la composición exacta de 3 columnas (1.42fr · 240px · 0.78fr),
 * el diálogo RPG único (reloj + pregunta + input + feedback) y la torre auténtica al centro.
 */
export const AlternativeAPrototype: React.FC = () => {
  const isDesktop = useIsDesktopLg();
  return (
    <div className="app-screen-shell relative w-full bg-[#101426] text-[#F2E8D5] flex flex-col">
      <PixelSceneBackdrop variant="arena" dimLevel="deep" />

      {/* Compact Top Bar matching Infinite Mode */}
      <header className="safe-top-bar relative z-10 border-b-4 border-[#080B16] bg-[#151B32]/95 px-3 py-2.5 sm:px-6">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <TopicPixelIcon topicId="naruto" size={24} />
            <div className="min-w-0">
              <p className="truncate font-pixel-title text-xs sm:text-sm text-[#FFFDF7] px-text-shadow">
                NARUTO · VERSUS ONLINE
              </p>
              <p className="font-pixel-hud text-sm sm:text-base leading-none text-[#77D8D5]">
                PISO 3 · RONDA 3 · SALA 3GBCL8
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <div className="rpg-inset px-2.5 py-1 font-pixel-hud text-lg leading-none text-[#F0C66A]">
              2150 PTS
            </div>
            <button
              type="button"
              aria-label="Sonido"
              className="rpg-btn rpg-btn-slate h-10 w-10 p-0"
            >
              <PixelIcon name="soundOn" size={16} />
            </button>
            <button
              type="button"
              className="rpg-btn rpg-btn-slate min-h-[40px] px-3 py-1 font-pixel-hud text-sm"
            >
              SALIR
            </button>
          </div>
        </div>
      </header>

      <main className="safe-bottom-bar relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-3 py-3 sm:px-6 sm:py-5">
        <div
          className="flex flex-col gap-3 sm:gap-4"
          style={
            isDesktop
              ? {
                  display: 'grid',
                  gridTemplateColumns: 'minmax(0, 1.42fr) 240px minmax(220px, 0.78fr)',
                  alignItems: 'center',
                  gap: '20px',
                }
              : undefined
          }
        >
          {/* Mobile Compact Horizontal Authentic Tower */}
          {!isDesktop && (
            <div>
              <PrototypeAuthenticMultiTower variant="horizontal" />
            </div>
          )}

          {/* LEFT PROTAGONIST STAGE: Compact Players Strip + Timer + Question + Input + Feedback */}
          <section
            aria-label="Escena principal Versus Online"
            className="rpg-panel-cyan flex flex-col p-3.5 sm:p-5 lg:p-6"
          >
            {/* Compact 4-Player Strip integrated cleanly at the top of the dialogue panel */}
            <div className="mb-3 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {PROTOTYPE_PLAYERS.map((p) => {
                const seat = SURVIVAL_SEAT_META[p.slot];
                const badge = getBadgeMeta(p.status);
                return (
                  <div
                    key={p.id}
                    className="rpg-inset flex items-center gap-1.5 px-2 py-1.5"
                    style={{ borderLeftWidth: '3px', borderLeftColor: seat.borderHex }}
                  >
                    <AvatarSprite
                      avatarId={p.avatarId}
                      animation={p.status === 'eliminated' ? 'defeat' : 'idle'}
                      size={22}
                      trimHeadroom
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-pixel-hud text-xs leading-tight text-[#FFFDF7]">
                        {p.name}
                      </p>
                      <div className="mt-0.5 flex items-center justify-between gap-1">
                        <span className="font-pixel-hud text-[11px] leading-none text-[#A6B4CC]">
                          P{p.currentFloor}
                        </span>
                        <span
                          className={`px-1 py-[1px] font-pixel-hud text-[10px] leading-none ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Countdown Header + 30-Segment Bar */}
            <div className="flex items-center justify-between gap-3">
              <div>
                <span className="font-pixel-title text-xs sm:text-sm text-[#77D8D5] px-text-shadow">
                  PISO 3 · DIFÍCIL
                </span>
                <p className="font-pixel-hud text-base leading-none text-[#D8CCB6] mt-0.5">
                  RONDA SIMULTÁNEA
                </p>
              </div>
              <div className="rpg-inset flex items-center gap-2 px-3 py-1 font-pixel-hud text-3xl leading-none text-[#77D8D5]">
                <PixelIcon name="clock" size={18} />
                <span>18s</span>
              </div>
            </div>

            <div
              aria-hidden="true"
              className="mt-2.5 grid gap-[2px] border-2 border-[#080B16] bg-[#101426] p-[3px]"
              style={{ gridTemplateColumns: 'repeat(30, minmax(0, 1fr))' }}
            >
              {TIMER_SEGMENTS.map((seg) => (
                <span
                  key={seg}
                  className={`block h-2 ${seg <= 18 ? 'bg-[#39B9D0]' : 'bg-[#151B32]'}`}
                />
              ))}
            </div>

            {/* Question Inset */}
            <div className="rpg-inset mt-3.5 mb-3.5 min-h-[84px] sm:min-h-[110px] flex items-center px-3.5 py-3 sm:px-5">
              <h1 className="font-pixel-body text-[17px] sm:text-[22px] font-bold leading-[1.35] text-[#FFFDF7]">
                Menciona un miembro de Akatsuki o ninja renegado de Naruto.
              </h1>
            </div>

            {/* Open-Text Input Form */}
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <input
                type="text"
                readOnly
                value="Kisame Hoshigaki"
                className="rpg-input min-h-[46px] flex-1 px-3.5 py-2 text-base font-semibold opacity-75"
              />
              <button
                type="button"
                className="rpg-btn rpg-btn-gold min-h-[46px] px-5 py-2 font-pixel-title text-xs tracking-wider opacity-75"
              >
                ACEPTADA ✓
              </button>
            </div>

            {/* Integrated Inline Feedback */}
            <div className="rpg-panel-green mt-3 flex items-center justify-between gap-2 px-3.5 py-2 text-sm text-[#7FB5A4]">
              <span className="flex items-center gap-2 font-bold text-[#F2E8D5]">
                <PixelIcon name="check" size={16} />
                Aceptada provisionalmente · esperando cierre de ronda
              </span>
              <span className="font-pixel-hud text-xl text-[#F0C66A]">
                +1120 PTS
              </span>
            </div>
          </section>

          {/* CENTER SPINE: Authentic Multi-Avatar Pagoda Tower */}
          {isDesktop && (
            <div className="flex justify-center">
              <PrototypeAuthenticMultiTower variant="vertical" />
            </div>
          )}

          {/* RIGHT LEDGER: Sealed Global Answers (matching Infinite Mode SELLADAS) */}
          <section
            aria-label="Respuestas selladas"
            className="rpg-panel-dark p-4 sm:p-5"
          >
            <div className="flex items-center justify-between border-b-2 border-[#394D70] pb-2.5">
              <h2 className="font-pixel-title text-xs tracking-wider text-[#F0C66A] px-text-shadow">
                SELLADAS
              </h2>
              <span className="font-pixel-hud text-xl leading-none text-[#77D8D5]">
                {PROTOTYPE_SEALED_ITEMS.length} BLOQ.
              </span>
            </div>

            <ul className="mt-3 space-y-2">
              {PROTOTYPE_SEALED_ITEMS.map((item) => (
                <li
                  key={`${item.level}-${item.canonicalName}`}
                  className="rpg-inset flex items-center justify-between gap-2 px-3 py-2 text-sm"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-pixel-hud text-lg leading-none text-[#C9ADF0] shrink-0">
                      P{item.level}
                    </span>
                    <span className="truncate font-pixel-body text-sm font-semibold text-[#F2E8D5]">
                      {item.canonicalName}
                    </span>
                  </div>
                  <PixelIcon name="lock" size={14} />
                </li>
              ))}
            </ul>
          </section>
        </div>
      </main>
    </div>
  );
};
