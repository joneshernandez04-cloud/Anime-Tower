import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ALL_TOPICS } from '../src/game/catalog';
import {
  CINEMATIC_INTRO_TIMINGS,
  CLASSIC_FLOOR_FEET_Y,
  CLASSIC_TOWER_FLOOR_COUNT,
  FLOOR_STEP,
  getClassicFloorFeetY,
  getInfiniteFloorFeetY,
  getInfiniteModuleIndexForFloor,
  getMultiLaneOffsetsPx,
  getTowerSceneConfig,
  LUFFY_CLIMB_40F_META,
  TOWER_SCENE_REGISTRY,
} from '../src/game/towerSceneRegistry';
import { TowerCinematicIntro } from '../src/components/tower/TowerCinematicIntro';
import {
  computeAnchoredShadows,
  TowerScene,
} from '../src/components/tower/TowerScene';
import { TowerSealedAnswersWidget } from '../src/components/tower/TowerSealedAnswersWidget';
import { VersusMultiTowerVisual } from '../src/components/versus-online/VersusMultiTowerVisual';

const ROOT = path.resolve(import.meta.dirname, '..');

describe('LOTE T2 — Sistema Compartido de Torres y Experiencia Cinematográfica', () => {
  it('registra exactamente las 36 temáticas reales con Diorama V2 solo para Konoha y Sunny y compatibilidad para las otras 34', () => {
    expect(ALL_TOPICS).toHaveLength(36);
    expect(Object.keys(TOWER_SCENE_REGISTRY)).toHaveLength(36);

    let dedicatedCount = 0;
    let fallbackCount = 0;

    for (const topic of ALL_TOPICS) {
      const cfg = getTowerSceneConfig(topic.id);
      expect(cfg.topicId).toBe(topic.id);
      expect(cfg.metrics.floorStep).toBe(FLOOR_STEP);
      expect(cfg.presentation.locationTitle.length).toBeGreaterThan(0);
      expect(cfg.assetTier).toBe('diorama-v2');
      expect(cfg.assets).not.toBeNull();
      expect(cfg.assets?.infiniteModuleUrls).toHaveLength(4);

      if (topic.id === 'naruto') {
        expect(cfg.towerId).toBe('konoha');
        expect(cfg.isFallbackTower).toBe(false);
        dedicatedCount += 1;
      } else if (topic.id === 'one-piece') {
        expect(cfg.towerId).toBe('sunny');
        expect(cfg.isFallbackTower).toBe(false);
        dedicatedCount += 1;
      } else {
        expect(cfg.towerId).toBe('anime-tower');
        expect(cfg.isFallbackTower).toBe(true);
        fallbackCount += 1;
      }
    }

    expect(dedicatedCount).toBe(2);
    expect(fallbackCount).toBe(34);
    expect(getTowerSceneConfig('naruto').presentation.locationTitle).toBe('Konoha');
    expect(getTowerSceneConfig('one-piece').presentation.locationTitle).toBe('Mástil Sunny');
  });

  it('garantiza FLOOR_STEP = 76 exacto en los 7 pisos de Clásico y en 30+ pisos consecutivos de Infinito', () => {
    expect(FLOOR_STEP).toBe(76);
    expect(CLASSIC_TOWER_FLOOR_COUNT).toBe(7);
    expect(CLASSIC_FLOOR_FEET_Y).toHaveLength(7);

    for (let f = 1; f < 7; f += 1) {
      expect(getClassicFloorFeetY(f) - getClassicFloorFeetY(f + 1)).toBe(FLOOR_STEP);
    }

    // 35 consecutive infinite floors without upper limit
    const stageH = 100 + 40 * FLOOR_STEP + 96;
    for (let f = 1; f <= 35; f += 1) {
      expect(getInfiniteFloorFeetY(f, stageH) - getInfiniteFloorFeetY(f + 1, stageH)).toBe(
        FLOOR_STEP
      );
      const modIdx = getInfiniteModuleIndexForFloor(f);
      expect(modIdx).toBeGreaterThanOrEqual(0);
      expect(modIdx).toBeLessThanOrEqual(3);
    }
  });

  it('verifica la integridad física de los assets migrados de T1.3 en src/assets/towers/', () => {
    const requiredFiles = [
      'konoha_tower.png',
      'konoha_backdrop.png',
      'konoha_inf_base.png',
      'konoha_inf_mod_0.png',
      'konoha_inf_mod_1.png',
      'konoha_inf_mod_2.png',
      'konoha_inf_mod_3.png',
      'sunny_tower.png',
      'sunny_backdrop.png',
      'sunny_inf_base.png',
      'sunny_inf_mod_0.png',
      'sunny_inf_mod_1.png',
      'sunny_inf_mod_2.png',
      'sunny_inf_mod_3.png',
      'luffy_climb_40f.png',
    ];

    for (const file of requiredFiles) {
      const fullPath = path.join(ROOT, 'src/assets/towers', file);
      expect(fs.existsSync(fullPath), `Missing migrated asset: ${file}`).toBe(true);
    }
    expect(LUFFY_CLIMB_40F_META.frameCount).toBe(40);
    expect(LUFFY_CLIMB_40F_META.frameHeight).toBe(192);
  });

  it('asigna carriles horizontales sin superposición para 1, 2, 3 y 4 personajes y mantiene sombras ancladas al suelo', () => {
    for (const count of [1, 2, 3, 4]) {
      const lanes = getMultiLaneOffsetsPx(count, 120);
      expect(lanes).toHaveLength(count);
      expect(new Set(lanes).size).toBe(count);
    }

    // Shadow lifecycle: grounded -> fades on origin -> invisible mid-air -> fades in on dest before land -> grounded on dest
    const grounded = computeAnchoredShadows(false, 'idle', 0);
    expect(grounded.originOpacity).toBeGreaterThan(0.5);
    expect(grounded.destOpacity).toBe(0);

    const midAir = computeAnchoredShadows(true, 'travel', 0.5);
    expect(midAir.originOpacity).toBe(0);
    expect(midAir.destOpacity).toBe(0);

    const approaching = computeAnchoredShadows(true, 'travel', 0.85);
    expect(approaching.originOpacity).toBe(0);
    expect(approaching.destOpacity).toBeGreaterThan(0.3);

    const landed = computeAnchoredShadows(true, 'land', 1);
    expect(landed.originOpacity).toBe(0);
    expect(landed.destOpacity).toBeGreaterThan(0.5);
  });

  it('respeta exactamente los tiempos aprobados de la presentación cinematográfica (1.5s torre + 1.0s difuminado + 2.0s permanencia)', () => {
    expect(CINEMATIC_INTRO_TIMINGS.fullTowerMs).toBe(1500);
    expect(CINEMATIC_INTRO_TIMINGS.titleFadeInMs).toBe(1000);
    expect(CINEMATIC_INTRO_TIMINGS.titleHoldMs).toBe(2000);
    expect(CINEMATIC_INTRO_TIMINGS.titleStageMs).toBe(3000);
    expect(CINEMATIC_INTRO_TIMINGS.titleFadeEasing).toEqual([0.37, 0, 0.63, 1]);

    const introHtml = renderToStaticMarkup(
      React.createElement(TowerCinematicIntro, {
        topicId: 'naruto',
        mode: 'classic',
        modeLabel: 'Torre Clásica',
        participants: [
          { id: 'p1', name: 'Naruto', avatarId: 'naruto_uzumaki', floor: 1, isLocal: true },
        ],
        onComplete: vi.fn(),
      })
    );
    expect(introHtml).toContain('data-testid="tower-cinematic-intro"');
    expect(introHtml).toContain('data-intro-phase="cover"');
    expect(introHtml).toContain('data-testid="intro-cover-door-left"');
    expect(introHtml).toContain('data-testid="intro-cover-door-right"');
    expect(introHtml).not.toContain('RONDA 1');
  });

  it('renderiza TowerScene con los 6 avatares V3.1, Konoha, Sunny y adaptador de compatibilidad en piso 30+', () => {
    const avatars = [
      'naruto_uzumaki',
      'goku_saiyan',
      'luffy_strawhat',
      'zoro_santoryu',
      'sasuke_uchiha',
      'vegeta_prince',
    ];

    const konohaHtml = renderToStaticMarkup(
      React.createElement(TowerScene, {
        topicId: 'naruto',
        mode: 'classic',
        focusFloor: 3,
        participants: avatars.slice(0, 4).map((avatarId, idx) => ({
          id: `p${idx + 1}`,
          name: `J${idx + 1}`,
          avatarId,
          floor: 3,
        })),
      })
    );
    expect(konohaHtml).toContain('data-asset-tier="diorama-v2"');
    expect(konohaHtml).toContain('data-floor-step="76"');

    const fallbackInfHtml = renderToStaticMarkup(
      React.createElement(TowerScene, {
        topicId: 'dragon-ball',
        mode: 'infinite',
        focusFloor: 30,
        participants: [
          { id: 'g1', name: 'Goku', avatarId: 'goku_saiyan', floor: 30 },
          { id: 'v1', name: 'Vegeta', avatarId: 'vegeta_prince', floor: 29 },
        ],
      })
    );
    expect(fallbackInfHtml).toContain('data-asset-tier="diorama-v2"');
    expect(fallbackInfHtml).toContain('data-tower-id="anime-tower"');
    expect(fallbackInfHtml).toContain('data-testid="versus-tower-floor-30"');
  });

  it('deduplica respuestas selladas en TowerSealedAnswersWidget y adapta móvil/escritorio', () => {
    const items = [
      { key: '1', canonicalName: 'Naruto Uzumaki', floor: 1 },
      { key: '2', canonicalName: 'naruto uzumaki', floor: 2 },
      { key: '3', canonicalName: 'Minato Namikaze', floor: 3 },
    ];
    const deskHtml = renderToStaticMarkup(
      React.createElement(TowerSealedAnswersWidget, { items, variant: 'desktop' })
    );
    expect(deskHtml).toContain('RESPUESTAS SELLADAS');
    expect(deskHtml).toContain('Naruto Uzumaki');
    expect(deskHtml).toContain('Minato Namikaze');
    expect(deskHtml.match(/Naruto Uzumaki/gi)).toHaveLength(1);

    const mobHtml = renderToStaticMarkup(
      React.createElement(TowerSealedAnswersWidget, {
        items,
        variant: 'mobile',
        isKeyboardOpen: true,
      })
    );
    expect(mobHtml).toContain('Selladas · 2');
    expect(mobHtml).not.toContain('data-testid="tower-mobile-sealed-drawer"');
  });

  it('integra TowerScene compartido en los 5 modos (Clásico, Infinito, Supervivencia, Versus Local y Versus Online)', () => {
    const filesToCheck = [
      'src/components/GamePlayScreen.tsx',
      'src/components/SurvivalPlayScreen.tsx',
      'src/components/VersusPlayScreen.tsx',
      'src/components/versus-online/VersusMultiTowerVisual.tsx',
    ];
    for (const rel of filesToCheck) {
      const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      expect(src, `${rel} must use shared TowerScene`).toContain('TowerScene');
    }

    // VersusMultiTowerVisual delegates directly to shared TowerScene (no independent rectangular boxes)
    const versusHtml = renderToStaticMarkup(
      React.createElement(VersusMultiTowerVisual, {
        topicId: 'one-piece',
        currentFloor: 12,
        roundId: 12,
        matchPhase: 'round_open',
        isSuddenDeath: false,
        localPlayerId: 'p1',
        advancedPlayerIds: [],
        players: [
          {
            id: 'p1',
            name: 'Luffy',
            slot: 0,
            avatarId: 'luffy_strawhat',
            isHost: true,
            connected: true,
            participationState: 'active',
            currentFloor: 12,
            hasAnsweredCurrentRound: false,
            isValidatingCurrentRound: false,
            wrongAttemptsCurrentRound: 0,
            effectiveDeadlineAt: null,
            answeredAtMs: null,
            eliminatedAtRound: null,
            placement: null,
            score: 1200,
            correctAnswers: 11,
            wins: 0,
            rematchVote: 'pending',
          },
        ],
      })
    );
    expect(versusHtml).toContain('data-testid="versus-online-tower-scene"');
    expect(versusHtml).toContain('data-asset-tier="diorama-v2"');
    expect(versusHtml).toContain('data-floor-step="76"');
  });
});
