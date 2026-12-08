import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  AvatarAscentTetherSvg,
  AvatarAscentVfx,
} from '../src/components/AvatarAscentVfx.tsx';
import { AvatarStoreScreen } from '../src/components/AvatarStoreScreen.tsx';
import { TowerVisual } from '../src/components/TowerVisual.tsx';
import {
  AVATAR_CATALOG,
  DEFAULT_AVATAR_ID,
  PILOT_AVATAR_ID,
  getAvatarById,
  type AvatarAscentVfxKind,
  type AvatarAscentVfxSpec,
} from '../src/game/avatarCatalog.ts';

describe('Etapa 2 · Fase 3 · Lote 2A — AvatarAscentVfx compartido y normalización', () => {
  it('renderiza todos los tipos de VFX soportados detrás del personaje', () => {
    const kinds: AvatarAscentVfxKind[] = [
      'rubber-snap',
      'ki-aura',
      'chakra-smoke',
      'sparks',
      'dust-puff',
      'blade-slash',
    ];

    for (const kind of kinds) {
      const spec: AvatarAscentVfxSpec = {
        kind,
        primaryColor: '#FFE885',
        secondaryColor: '#25D9C4',
        layer: 'behind',
        origin: kind === 'ki-aura' ? 'body-back' : 'feet',
      };
      const html = renderToStaticMarkup(
        React.createElement(AvatarAscentVfx, {
          burstKey: 1,
          vfx: spec,
          anchorX: 32,
          anchorY: 91,
        })
      );
      expect(html).toContain(`data-vfx-kind="${kind}"`);
      expect(html).toContain('z-0');
      expect(html).toContain('#FFE885');
    }
  });

  it('no renderiza efectos cuando vfx es undefined, burstKey <= 0 o prefers-reduced-motion está activo', () => {
    const spec: AvatarAscentVfxSpec = {
      kind: 'ki-aura',
      primaryColor: '#F97316',
      secondaryColor: '#FDE047',
      layer: 'behind',
      origin: 'body-back',
    };

    expect(
      renderToStaticMarkup(
        React.createElement(AvatarAscentVfx, {
          burstKey: 0,
          vfx: spec,
          anchorX: 32,
          anchorY: 91,
        })
      )
    ).toBe('');

    expect(
      renderToStaticMarkup(
        React.createElement(AvatarAscentVfx, {
          burstKey: 1,
          vfx: undefined,
          anchorX: 32,
          anchorY: 91,
        })
      )
    ).toBe('');

    expect(
      renderToStaticMarkup(
        React.createElement(AvatarAscentVfx, {
          burstKey: 1,
          vfx: spec,
          anchorX: 32,
          anchorY: 91,
          reducedMotion: true,
        })
      )
    ).toBe('');
  });

  it('conserva compatibilidad con TowerVisual y AvatarStoreScreen para Luffy y classic_climber', () => {
    const sampleTiers = [
      { level: 1, status: 'completed' as const, answer: 'Luffy' },
      { level: 2, status: 'active' as const },
      { level: 3, status: 'locked' as const },
    ];
    const luffyTowerHtml = renderToStaticMarkup(
      React.createElement(TowerVisual, {
        tiers: sampleTiers,
        variant: 'vertical',
        topicId: 'one-piece',
        gameMode: 'classic',
        activeAvatarId: PILOT_AVATAR_ID,
      })
    );
    expect(luffyTowerHtml).toContain('data-testid="tower-elastic-tether"');
    expect(luffyTowerHtml).toContain(`data-avatar-id="${PILOT_AVATAR_ID}"`);

    const classicTowerHtml = renderToStaticMarkup(
      React.createElement(TowerVisual, {
        tiers: sampleTiers,
        variant: 'vertical',
        topicId: 'one-piece',
        gameMode: 'classic',
        activeAvatarId: DEFAULT_AVATAR_ID,
      })
    );
    expect(classicTowerHtml).not.toContain('data-testid="tower-elastic-tether"');
    expect(classicTowerHtml).toContain(`data-avatar-id="${DEFAULT_AVATAR_ID}"`);

    const storeLuffyHtml = renderToStaticMarkup(
      React.createElement(AvatarStoreScreen, {
        activeAvatarId: PILOT_AVATAR_ID,
        onSelectAvatar: () => {},
        onBack: () => {},
        onOpenSettings: () => {},
        soundEnabled: true,
        onToggleSound: () => {},
        balance: 300,
        unlockedAvatarIds: [DEFAULT_AVATAR_ID, PILOT_AVATAR_ID],
      })
    );
    expect(storeLuffyHtml).toContain('data-testid="avatar-store-anime-tower-scene"');
    expect(storeLuffyHtml).toContain('data-tower-id="anime-tower"');
    expect(storeLuffyHtml).toContain(`data-avatar-id="${PILOT_AVATAR_ID}"`);

    const storeClassicHtml = renderToStaticMarkup(
      React.createElement(AvatarStoreScreen, {
        activeAvatarId: DEFAULT_AVATAR_ID,
        onSelectAvatar: () => {},
        onBack: () => {},
        onOpenSettings: () => {},
        soundEnabled: true,
        onToggleSound: () => {},
        balance: 0,
        unlockedAvatarIds: [DEFAULT_AVATAR_ID],
      })
    );
    expect(storeClassicHtml).toContain('data-testid="avatar-store-anime-tower-scene"');
    expect(storeClassicHtml).toContain(`data-avatar-id="${DEFAULT_AVATAR_ID}"`);

    // Verificar AvatarAscentTetherSvg directo
    const dummyRef = { current: null };
    const tetherHtml = renderToStaticMarkup(
      React.createElement(AvatarAscentTetherSvg, {
        svgRef: dummyRef,
        outlineRef: dummyRef,
        fillRef: dummyRef,
        shadeRef: dummyRef,
        gripRef: dummyRef,
        testId: 'shared-tether-test',
        variant: 'tower',
      })
    );
    expect(tetherHtml).toContain('data-testid="shared-tether-test"');
  });

  it('incluye los 7 avatares integrados y alinea metadata.json de Luffy con avatarCatalog.ts', () => {
    expect(AVATAR_CATALOG.map((a) => a.id)).toEqual([
      DEFAULT_AVATAR_ID,
      PILOT_AVATAR_ID,
      'zoro_santoryu',
      'naruto_uzumaki',
      'sasuke_uchiha',
      'goku_saiyan',
      'vegeta_prince',
    ]);

    const luffy = getAvatarById(PILOT_AVATAR_ID);
    const metaPath = path.resolve(
      process.cwd(),
      'src/assets/avatars/luffy_strawhat/metadata.json'
    );
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));

    expect(meta.animations).toEqual(luffy.spritesheet?.animations);
    expect(meta.anchor).toEqual(luffy.spritesheet?.anchor);
    expect(meta.frameWidth).toBe(luffy.spritesheet?.frameWidth);
    expect(meta.frameHeight).toBe(luffy.spritesheet?.frameHeight);
    expect(meta.ascentProfile).toEqual(luffy.ascentProfile);
  });
});
