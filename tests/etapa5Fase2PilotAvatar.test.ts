import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AvatarPortrait, AvatarSprite } from '../src/components/AvatarSprite';
import { AvatarStoreScreen } from '../src/components/AvatarStoreScreen';
import { ResultsScreen } from '../src/components/ResultsScreen';
import { TopicIntroCover } from '../src/components/TopicIntroCover';
import {
  FLOOR_CHAMBER_WIDTHS_PX,
  HORIZONTAL_CHIBI_HEADROOM_PX,
  LUFFY_CLIMB_FOOT_LIFT_NATIVE_PX,
  MAX_ASCENT_FRAME_DELTA_MS,
  PEDESTAL_WIDTH_PX,
  TOP_CLIMBER_HEADROOM_PX,
  TOWER_AXIS_X_PX,
  TOWER_STACK_WIDTH_PX,
  TowerVisual,
  VERTICAL_CHIBI_WIDTH_PX,
  advanceAscentElapsedMs,
  getFloorProgressionTier,
  getHorizontalColumnCenterPx,
  getVerticalFloorFeetY,
  sampleAscentFrame,
  type TowerTierInfo,
} from '../src/components/TowerVisual';
import {
  AVATAR_CATALOG,
  AVATAR_FRANCHISES,
  DEFAULT_AVATAR_ID,
  PILOT_AVATAR_ID,
  getAvatarAnchor,
  getAvatarById,
  getAvatarDisplayMetrics,
  getAvatarPreviewDurationMs,
  getAvatarsByFranchise,
  isChibiSpritesheetAvatar,
} from '../src/game/avatarCatalog';
import {
  getDemoPhaseLabel,
  getPreviewStageAnchor,
  sampleAvatarPreviewDemoFrame,
} from '../src/game/avatarPreviewDemo';
import { getTopicById } from '../src/game/catalog';
import type { GameSummary } from '../src/game/types';
import {
  AVATAR_PILOT_STORAGE_KEY,
  loadStoredActiveAvatarId,
  saveStoredActiveAvatarId,
} from '../src/hooks/useAvatarSelection';

interface DecodedPng {
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  rgba: Uint8Array;
}

function decodeRgbaPng(relPath: string): DecodedPng {
  const buf = readFileSync(resolve(process.cwd(), relPath));
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  for (let i = 0; i < sig.length; i += 1) {
    expect(buf[i]).toBe(sig[i]);
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const bitDepth = buf[24];
  const colorType = buf[25];

  let pos = 8;
  const idatChunks: Buffer[] = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    if (type === 'IDAT') {
      idatChunks.push(buf.subarray(pos + 8, pos + 8 + len));
    }
    pos += 12 + len;
  }

  const raw = inflateSync(Buffer.concat(idatChunks));
  const stride = width * 4 + 1;
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    // Filter type 0 (None)
    expect(raw[y * stride]).toBe(0);
    rgba.set(raw.subarray(y * stride + 1, (y + 1) * stride), y * width * 4);
  }
  return { width, height, bitDepth, colorType, rgba };
}

const SAMPLE_TIERS: TowerTierInfo[] = Array.from({ length: 7 }, (_, idx) => ({
  level: idx + 1,
  status: idx === 0 ? 'completed' : idx === 1 ? 'active' : 'locked',
}));

function buildSampleSummary(overrides: Partial<GameSummary> = {}): GameSummary {
  return {
    gameMode: 'classic',
    topicId: 'one-piece',
    topicName: 'One Piece',
    topicMode: 'franchise',
    completedTower: true,
    maxLevelReached: 7,
    correctCount: 7,
    failedCount: 0,
    unreachedCount: 0,
    totalScore: 2100,
    totalTimeSeconds: 48,
    successRate: 100,
    bestStreak: 7,
    rank: 'Leyenda Otaku',
    outcomes: SAMPLE_TIERS.map((t) => ({
      level: t.level,
      prompt: `Pregunta ${t.level}`,
      difficulty: 'Fácil',
      status: 'completed',
      acceptedAnswer: `Respuesta ${t.level}`,
      mostObviousAnswer: `Obvia ${t.level}`,
      alternativeAnswers: [`Respuesta ${t.level}`],
      timeUsedSeconds: 7,
      timeRemainingSeconds: 23,
      basePoints: 200,
      speedBonus: 100,
      totalPoints: 300,
      attempts: 1,
    })),
    playedAt: '2026-12-03T12:00:00.000Z',
    ...overrides,
  };
}

describe('Etapa 5 Fase 2.1 · Pilot Asset Pixel & Metadata Integrity (Monkey D. Luffy 64×96)', () => {
  it('verifies spritesheet.png dimensions (384x384 RGBA, 6x4 of 64x96), zero edge clipping, elastic climb reach, and distinct frames', () => {
    const rel = 'src/assets/avatars/luffy_strawhat/spritesheet.png';
    expect(existsSync(resolve(process.cwd(), rel))).toBe(true);
    const png = decodeRgbaPng(rel);

    expect(png.width).toBe(512);
    expect(png.height).toBe(384);
    expect(png.bitDepth).toBe(8);
    expect(png.colorType).toBe(6); // RGBA

    const alphaAt = (x: number, y: number) => png.rgba[(y * png.width + x) * 4 + 3];
    // Four outer corners strictly transparent
    expect(alphaAt(0, 0)).toBe(0);
    expect(alphaAt(511, 0)).toBe(0);
    expect(alphaAt(0, 383)).toBe(0);
    expect(alphaAt(511, 383)).toBe(0);

    const frameW = 64;
    const frameH = 96;
    const expectedCounts = [6, 8, 4, 6]; // idle, climb, land, victory
    const climbHashes = new Set<string>();
    const landHashes = new Set<string>();
    const victoryHashes = new Set<string>();
    const climbMinY: number[] = [];

    for (let row = 0; row < 4; row += 1) {
      for (let col = 0; col < 8; col += 1) {
        let opaque = 0;
        let minY = frameH;
        let maxY = -1;
        let clippedEdgePixels = 0;
        const frameBuf = Buffer.alloc(frameW * frameH * 4);
        for (let y = 0; y < frameH; y += 1) {
          for (let x = 0; x < frameW; x += 1) {
            const srcIdx = ((row * frameH + y) * png.width + (col * frameW + x)) * 4;
            const dstIdx = (y * frameW + x) * 4;
            frameBuf[dstIdx] = png.rgba[srcIdx];
            frameBuf[dstIdx + 1] = png.rgba[srcIdx + 1];
            frameBuf[dstIdx + 2] = png.rgba[srcIdx + 2];
            frameBuf[dstIdx + 3] = png.rgba[srcIdx + 3];
            if (png.rgba[srcIdx + 3] > 0) {
              opaque += 1;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
              if (x === 0 || x === frameW - 1 || y === 0 || y === frameH - 1) {
                clippedEdgePixels += 1;
              }
            }
          }
        }

        if (col < expectedCounts[row]) {
          expect(opaque).toBeGreaterThan(1000);
          // Zero clipped boundary pixels on any active frame
          expect(clippedEdgePixels).toBe(0);

          if (row === 0 || (row === 2 && col >= 1)) {
            // Consistent ground-shadow anchor across all idle and grounded land frames
            expect(maxY).toBeGreaterThanOrEqual(90);
            expect(maxY).toBeLessThanOrEqual(91);
          }
          const hash = createHash('sha256').update(frameBuf).digest('hex');
          if (row === 1) {
            climbHashes.add(hash);
            climbMinY.push(minY);
          } else if (row === 2) {
            landHashes.add(hash);
          } else if (row === 3) {
            victoryHashes.add(hash);
          }
        } else {
          // Unused grid slots stay 100% transparent
          expect(opaque).toBe(0);
        }
      }
    }

    // All 8 climb, 4 land, and 6 victory keyframes are visually distinct
    expect(climbHashes.size).toBe(8);
    expect(landHashes.size).toBe(4);
    expect(victoryHashes.size).toBe(6);

    // Gomu Gomu elastic arm stretch reaches high into upper headroom on frames 1 & 2
    expect(climbMinY[0]).toBeGreaterThanOrEqual(28);
    expect(climbMinY[1]).toBeLessThanOrEqual(10);
    expect(climbMinY[2]).toBeLessThanOrEqual(10);
  });

  it('verifies portrait.png dimensions (64x64 RGBA) and transparent background', () => {
    const rel = 'src/assets/avatars/luffy_strawhat/portrait.png';
    expect(existsSync(resolve(process.cwd(), rel))).toBe(true);
    const png = decodeRgbaPng(rel);

    expect(png.width).toBe(64);
    expect(png.height).toBe(64);
    expect(png.colorType).toBe(6);

    const alphaAt = (x: number, y: number) => png.rgba[(y * 64 + x) * 4 + 3];
    expect(alphaAt(0, 0)).toBe(0);
    expect(alphaAt(63, 0)).toBe(0);
    expect(alphaAt(0, 63)).toBe(0);
    expect(alphaAt(63, 63)).toBe(0);

    let opaque = 0;
    for (let i = 3; i < png.rgba.length; i += 4) {
      if (png.rgba[i] > 0) opaque += 1;
    }
    expect(opaque).toBeGreaterThan(1800);
  });

  it('keeps metadata.json synchronized with AVATAR_CATALOG (64x96, 4 animations, ascentProfile) and editable source', () => {
    const meta = JSON.parse(
      readFileSync(
        resolve(process.cwd(), 'src/assets/avatars/luffy_strawhat/metadata.json'),
        'utf8'
      )
    );
    const luffy = getAvatarById(PILOT_AVATAR_ID);

    expect(meta.avatarId).toBe(luffy.id);
    expect(meta.licenseStatus).toBe('internal_prototype_requires_license');
    expect(meta.frameWidth).toBe(64);
    expect(meta.frameHeight).toBe(96);
    expect(meta.sheetWidth).toBe(512);
    expect(meta.sheetHeight).toBe(384);
    expect(meta.frameWidth).toBe(luffy.spritesheet?.frameWidth);
    expect(meta.frameHeight).toBe(luffy.spritesheet?.frameHeight);
    expect(meta.sheetWidth).toBe(luffy.spritesheet?.sheetWidth);
    expect(meta.sheetHeight).toBe(luffy.spritesheet?.sheetHeight);
    expect(meta.anchor).toEqual(luffy.spritesheet?.anchor);
    expect(meta.visualBodyHeight).toBe(luffy.spritesheet?.visualBodyHeight);
    expect(meta.animations.idle.frameCount).toBe(6);
    expect(meta.animations.climb.frameCount).toBe(8);
    expect(meta.animations.climb.loop).toBe(false);
    expect(meta.animations.land.frameCount).toBe(4);
    expect(meta.animations.land.loop).toBe(false);
    expect(meta.animations.victory.frameCount).toBe(6);
    expect(meta.ascentProfile.style).toBe('elastic-grapple');
    expect(luffy.ascentProfile.style).toBe('elastic-grapple');
    expect(luffy.ascentProfile.vfx?.layer).toBe('behind');
    expect(luffy.ascentProfile.vfx?.origin).toBe('feet');
    expect(
      existsSync(
        resolve(
          process.cwd(),
          'src/assets/avatars/luffy_strawhat',
          meta.editableSource
        )
      )
    ).toBe(true);

    // Anchor & display metrics helper accuracy
    expect(getAvatarAnchor(luffy, 'idle')).toEqual({ x: 32, y: 91 });
    expect(getAvatarDisplayMetrics(luffy, 64, 'idle')).toEqual({
      width: 64,
      height: 96,
      scale: 1,
      anchorX: 32,
      anchorY: 91,
    });
    expect(getAvatarDisplayMetrics(luffy, 44, 'climb')).toEqual({
      width: 44,
      height: 66,
      scale: 44 / 64,
      anchorX: 22,
      anchorY: 63,
    });
  });
});

describe('Etapa 5 Fase 2 · Avatar Catalog & Pilot Selection Persistence', () => {
  it('defaults safely to classic_climber and exposes extensible franchise registry', () => {
    expect(DEFAULT_AVATAR_ID).toBe('classic_climber');
    expect(getAvatarById(undefined).id).toBe('classic_climber');
    expect(getAvatarById('non-existent-id').id).toBe('classic_climber');
    expect(isChibiSpritesheetAvatar('classic_climber')).toBe(false);
    expect(isChibiSpritesheetAvatar(PILOT_AVATAR_ID)).toBe(true);

    const franchiseIds = AVATAR_FRANCHISES.map((f) => f.id);
    expect(franchiseIds).toEqual(['original', 'one-piece', 'dragon-ball', 'naruto']);
    expect(getAvatarsByFranchise('one-piece').map((a) => a.id)).toEqual([
      PILOT_AVATAR_ID,
      'zoro_santoryu',
    ]);
    expect(AVATAR_CATALOG.length).toBeGreaterThanOrEqual(2);
  });

  it('persists and validates active avatar selection cleanly with corrupt-storage fallback', () => {
    const storageMap = new Map<string, string>();
    const prevWindow = globalThis.window;
    (globalThis as unknown as { window: unknown }).window = {
      localStorage: {
        getItem: (k: string) => storageMap.get(k) ?? null,
        setItem: (k: string, v: string) => storageMap.set(k, v),
      },
    };
    try {
      expect(loadStoredActiveAvatarId()).toBe(DEFAULT_AVATAR_ID);

      saveStoredActiveAvatarId(PILOT_AVATAR_ID);
      expect(loadStoredActiveAvatarId()).toBe(PILOT_AVATAR_ID);

      storageMap.set(AVATAR_PILOT_STORAGE_KEY, '{broken-json');
      expect(loadStoredActiveAvatarId()).toBe(DEFAULT_AVATAR_ID);

      storageMap.set(
        AVATAR_PILOT_STORAGE_KEY,
        JSON.stringify({ activeAvatarId: 'unknown_avatar' })
      );
      expect(loadStoredActiveAvatarId()).toBe(DEFAULT_AVATAR_ID);
    } finally {
      (globalThis as unknown as { window: unknown }).window = prevWindow;
    }
  });
});

describe('Etapa 5 Fase 2.1 · Single Reusable AvatarSprite, Grounded Tower & Screen Integrations', () => {
  it('renders AvatarSprite cleanly for both spritesheet (64x96 Luffy) and classic_matrix across all 4 animations', () => {
    for (const animation of ['idle', 'climb', 'land', 'victory'] as const) {
      const luffyHtml = renderToStaticMarkup(
        React.createElement(AvatarSprite, {
          avatarId: PILOT_AVATAR_ID,
          animation,
          size: 64,
          title: 'Monkey D. Luffy',
        })
      );
      expect(luffyHtml).toContain('data-avatar-id="luffy_strawhat"');
      expect(luffyHtml).toContain('data-avatar-render="spritesheet"');
      expect(luffyHtml).toContain(`data-avatar-animation="${animation}"`);
      expect(luffyHtml).toContain('image-rendering:pixelated');
      expect(luffyHtml).toContain('background-size:512px 384px');
      expect(luffyHtml).toContain('width:64px;height:96px');
    }

    // trimHeadroom preserves visual body + 4px top breathing room for square Cover/Results boxes
    const trimmedHtml = renderToStaticMarkup(
      React.createElement(AvatarSprite, {
        avatarId: PILOT_AVATAR_ID,
        animation: 'victory',
        size: 64,
        trimHeadroom: true,
      })
    );
    expect(trimmedHtml).toContain('width:64px;height:68px');

    for (const animation of ['idle', 'climb', 'land', 'victory'] as const) {
      const classicHtml = renderToStaticMarkup(
        React.createElement(AvatarSprite, {
          avatarId: DEFAULT_AVATAR_ID,
          animation,
          size: 64,
        })
      );
      expect(classicHtml).toContain('data-avatar-render="classic-matrix"');
      expect(classicHtml).toContain(`data-avatar-animation="${animation}"`);
      expect(classicHtml).toContain('<svg');
    }

    const portraitHtml = renderToStaticMarkup(
      React.createElement(AvatarPortrait, {
        avatarId: PILOT_AVATAR_ID,
        size: 64,
      })
    );
    expect(portraitHtml).toContain('/src/assets/avatars/luffy_strawhat/portrait.png');
    expect(portraitHtml).toContain('image-rendering:pixelated');
  });

  it('renders AvatarStoreScreen with Store/Inventory tabs, franchise filters, two-platform demo stage, and ONE single ▶ PROBAR ANIMACIÓN button (zero individual pose buttons)', () => {
    const html = renderToStaticMarkup(
      React.createElement(AvatarStoreScreen, {
        activeAvatarId: PILOT_AVATAR_ID,
        onSelectAvatar: () => {},
        onBack: () => {},
        onOpenSettings: () => {},
        soundEnabled: true,
        onToggleSound: () => {},
      })
    );

    expect(html).toContain('AVATARES DE LA TORRE');
    expect(html).toContain('data-testid="avatars-tab-store"');
    expect(html).toContain('data-testid="avatars-tab-inventory"');
    expect(html).toContain('data-testid="avatar-demo-stage"');
    expect(html).toContain('data-testid="avatar-demo-platform-lower"');
    expect(html).toContain('data-testid="avatar-demo-platform-upper"');
    expect(html).toContain('data-testid="avatar-demo-elastic-tether"');
    expect(html).toContain('data-testid="avatar-demo-btn"');
    expect(html).toContain('PROBAR ANIMACIÓN');
    // Individual pose buttons must be completely gone
    expect(html).not.toContain('data-testid="avatar-anim-idle"');
    expect(html).not.toContain('data-testid="avatar-anim-climb"');
    expect(html).not.toContain('data-testid="avatar-anim-land"');
    expect(html).not.toContain('data-testid="avatar-anim-victory"');
    expect(html).toContain('IMPULSO ELÁSTICO GOMU GOMU');
    expect(html).toContain('Monkey D. Luffy');
    expect(html).toContain('Escalador Clásico');
  });

  it('shows Luffy in TopicIntroCover only when a chibi avatar is active', () => {
    const topic = getTopicById('one-piece')!;
    const withLuffy = renderToStaticMarkup(
      React.createElement(TopicIntroCover, {
        topic,
        modeLabel: 'Torre Clásica',
        source: 'manual',
        activeAvatarId: PILOT_AVATAR_ID,
      })
    );
    expect(withLuffy).toContain('data-testid="intro-cover-avatar"');
    expect(withLuffy).toContain('data-avatar-id="luffy_strawhat"');
    expect(withLuffy).toContain('data-avatar-animation="idle"');

    const withClassic = renderToStaticMarkup(
      React.createElement(TopicIntroCover, {
        topic,
        modeLabel: 'Torre Clásica',
        source: 'manual',
        activeAvatarId: DEFAULT_AVATAR_ID,
      })
    );
    expect(withClassic).not.toContain('data-testid="intro-cover-avatar"');
  });

  it('renders grounded Luffy on architectural platforms in Solo Classic & Infinite (vertical + horizontal) without CSS scaling/float distortion, leaving Versus, Survival, and Showcase untouched', () => {
    const soloVertical = renderToStaticMarkup(
      React.createElement(TowerVisual, {
        tiers: SAMPLE_TIERS,
        variant: 'vertical',
        topicId: 'one-piece',
        gameMode: 'classic',
        activeAvatarId: PILOT_AVATAR_ID,
      })
    );
    expect(soloVertical).toContain('data-avatar-id="luffy_strawhat"');
    expect(soloVertical).toContain('data-avatar-render="spritesheet"');
    expect(soloVertical).toContain('data-testid="tower-climber-vertical"');
    expect(soloVertical).toContain('data-grounded-level="2"');
    expect(soloVertical).toContain('data-ascent-phase="idle"');
    expect(soloVertical).toContain('data-tower-platform="true"');
    // Architectural platforms exist on all 7 floors
    const platformMatches = soloVertical.match(/data-tower-platform="true"/g) ?? [];
    expect(platformMatches.length).toBe(7);
    // No generic CSS float/leap distortions on spritesheet avatars
    expect(soloVertical).not.toContain('animate-px-climber-leap');
    expect(soloVertical).not.toContain('animate-px-float');

    const soloHorizontal = renderToStaticMarkup(
      React.createElement(TowerVisual, {
        tiers: SAMPLE_TIERS,
        variant: 'horizontal',
        topicId: 'one-piece',
        gameMode: 'infinite',
        activeAvatarId: PILOT_AVATAR_ID,
      })
    );
    expect(soloHorizontal).toContain('data-avatar-id="luffy_strawhat"');
    expect(soloHorizontal).toContain('data-testid="tower-climber-horizontal"');
    expect(soloHorizontal).toContain('data-grounded-level="2"');
    expect(soloHorizontal).not.toContain('animate-px-climber-leap');
    expect(soloHorizontal).not.toContain('animate-px-float');

    const soloVictory = renderToStaticMarkup(
      React.createElement(TowerVisual, {
        tiers: SAMPLE_TIERS,
        variant: 'vertical',
        topicId: 'one-piece',
        gameMode: 'classic',
        activeAvatarId: PILOT_AVATAR_ID,
        celebrateSummit: true,
      })
    );
    expect(soloVictory).toContain('data-avatar-animation="victory"');

    // Versus, Survival, and Title Showcase MUST NOT render chibi avatar
    for (const props of [
      { gameMode: 'versus' as const, activeTeam: 'red' as const },
      { gameMode: 'survival' as const, activePlayerColor: '#7FB5A4' },
      { gameMode: 'classic' as const, showcase: true },
    ]) {
      const html = renderToStaticMarkup(
        React.createElement(TowerVisual, {
          tiers: SAMPLE_TIERS,
          variant: 'vertical',
          topicId: 'one-piece',
          activeAvatarId: PILOT_AVATAR_ID,
          ...props,
        })
      );
      expect(html).not.toContain('data-avatar-id="luffy_strawhat"');
    }
  });

  it('displays celebratory Luffy in ResultsScreen ONLY on real victory/record and strictly idle on defeat (even with 5 correct answers)', () => {
    const victoryHtml = renderToStaticMarkup(
      React.createElement(ResultsScreen, {
        summary: buildSampleSummary({ completedTower: true, correctCount: 7 }),
        activeAvatarId: PILOT_AVATAR_ID,
        onPlayAgain: () => {},
        onChangeTopic: () => {},
        onBackToMenu: () => {},
      })
    );
    expect(victoryHtml).toContain('data-testid="results-avatar-stage"');
    expect(victoryHtml).toContain('data-avatar-animation="victory"');

    // Infinite new personal record also counts as real celebration
    const infiniteRecordHtml = renderToStaticMarkup(
      React.createElement(ResultsScreen, {
        summary: buildSampleSummary({
          gameMode: 'infinite',
          completedTower: false,
          isNewInfiniteRecord: true,
          correctCount: 9,
          maxLevelReached: 9,
        }),
        activeAvatarId: PILOT_AVATAR_ID,
        onPlayAgain: () => {},
        onChangeTopic: () => {},
        onBackToMenu: () => {},
      })
    );
    expect(infiniteRecordHtml).toContain('data-avatar-animation="victory"');

    // Defeat on Floor 6 (5 correct answers, did NOT conquer tower) MUST stay idle — never victory!
    const lateDefeatHtml = renderToStaticMarkup(
      React.createElement(ResultsScreen, {
        summary: buildSampleSummary({
          completedTower: false,
          isNewInfiniteRecord: false,
          correctCount: 5,
          failedCount: 1,
          maxLevelReached: 5,
        }),
        activeAvatarId: PILOT_AVATAR_ID,
        onPlayAgain: () => {},
        onChangeTopic: () => {},
        onBackToMenu: () => {},
      })
    );
    expect(lateDefeatHtml).toContain('data-testid="results-avatar-stage"');
    expect(lateDefeatHtml).toContain('data-avatar-animation="idle"');
    expect(lateDefeatHtml).not.toContain('data-avatar-animation="victory"');
  });

  it('obeys page visibility and prefers-reduced-motion inside AvatarSprite', () => {
    const src = readFileSync(
      resolve(process.cwd(), 'src/components/AvatarSprite.tsx'),
      'utf8'
    );
    expect(src).toContain('subscribePageVisibility');
    expect(src).toContain('isDocumentHidden');
    expect(src).toContain('(prefers-reduced-motion: reduce)');
    expect(src).toContain('frameIndexOverride');
  });
});

describe('Etapa 5 Fase 2.2 · Continuous rAF Climbing, Unified 50% Axis, 10 Architectures & Floor Ornaments', () => {
  it('interpolates continuous 1140ms vertical climbing with ZERO teleportation, monotonic compensated visual feet (zero overshoot), Gomu Gomu elastic tether, and synchronized 6 climb + 3 land frames', () => {
    const luffy = getAvatarById(PILOT_AVATAR_ID);
    const { anticipationMs, travelMs, landingMs } = luffy.ascentProfile;
    expect(anticipationMs).toBe(260);
    expect(travelMs).toBe(620);
    expect(landingMs).toBe(260);
    expect(anticipationMs + travelMs + landingMs).toBe(1140);

    const originY = getVerticalFloorFeetY(6); // Floor 1
    const destY = getVerticalFloorFeetY(5); // Floor 2
    expect(originY).toBeGreaterThan(destY);

    const scale = VERTICAL_CHIBI_WIDTH_PX / 64;
    const anchorY = Math.round(91 * scale);

    const sampleAt = (elapsedMs: number, reducedMotion = false) =>
      sampleAscentFrame({
        elapsedMs,
        originX: TOWER_AXIS_X_PX,
        originY,
        destX: TOWER_AXIS_X_PX,
        destY,
        anticipationMs,
        travelMs,
        landingMs,
        orientation: 'vertical',
        isChibi: true,
        reducedMotion,
        hasElasticTether: true,
        spriteScale: scale,
      });

    // Beats 1 & 2 (0..259ms): MUST remain strictly at origin terrace (ZERO teleportation!)
    const t0 = sampleAt(0);
    const t60 = sampleAt(60);
    const t160 = sampleAt(160);
    const t250 = sampleAt(250);
    for (const s of [t0, t60, t160, t250]) {
      expect(s.x).toBe(TOWER_AXIS_X_PX);
      expect(s.y).toBe(originY);
      expect(s.spriteOffsetY).toBe(0);
      expect(s.phase).toBe('anticipation');
      expect(s.animation).toBe('climb');
      expect(s.airborneFactor).toBe(0);
      expect(s.completed).toBe(false);
    }
    expect(t0.frameIndex).toBe(0); // crouch/prepare
    expect(t0.tether.visible).toBe(false);
    expect(t160.frameIndex).toBe(1); // Gomu Gomu elastic stretch upward
    expect(t160.tether.visible).toBe(true);
    expect(t160.tether.toY).toBeLessThan(t160.tether.fromY); // shoots strictly upward
    expect(t250.tether.visible).toBe(true);
    expect(t250.tether.anchored).toBe(true); // latched onto upper terrace lip

    // Beats 3, 4 & 5 (260..879ms): continuous monotonic ascent + compensated rendered pixel feet!
    const travelTimes = [280, 340, 420, 500, 580, 660, 740, 820, 865];
    const travelSamples = travelTimes.map((ms) => sampleAt(ms));
    const groundedFootBaselineY = originY - anchorY + 94 * scale;
    const destFootBaselineY = destY - anchorY + 94 * scale;

    let prevRenderedFeetY = groundedFootBaselineY;
    for (let i = 0; i < travelSamples.length; i += 1) {
      const s = travelSamples[i];
      expect(s.phase).toBe('travel');
      expect(s.animation).toBe('climb');
      expect(s.y).toBeLessThan(originY);
      expect(s.y).toBeGreaterThan(destY);
      expect(s.x).toBeGreaterThan(TOWER_AXIS_X_PX); // outward cornice-clearing arc
      if (i > 0) {
        expect(s.y).toBeLessThan(travelSamples[i - 1].y); // strictly ascending world Y
      }

      // Verify ACTUAL rendered pixel feet (with internal climb[2..5] lift compensated) NEVER jump or overshoot!
      const frameMaxY = 94 - (LUFFY_CLIMB_FOOT_LIFT_NATIVE_PX[s.frameIndex ?? 0] ?? 0);
      const renderedFeetY = (s.y - anchorY + s.spriteOffsetY) + frameMaxY * scale;
      expect(renderedFeetY).toBeLessThan(prevRenderedFeetY); // strictly monotonic upward!
      expect(renderedFeetY).toBeGreaterThanOrEqual(destFootBaselineY - 0.5); // ZERO 117% overshoot!
      prevRenderedFeetY = renderedFeetY;

      // Tether, when visible, must NEVER invert downward
      if (s.tether.visible) {
        expect(s.tether.toY).toBeLessThan(s.tether.fromY);
      }
    }

    // Tether contracts cleanly between launch (280ms) and mid-climb (500ms)
    const earlyTetherLen = Math.abs(travelSamples[0].tether.fromY - travelSamples[0].tether.toY);
    const midTetherLen = Math.abs(travelSamples[3].tether.fromY - travelSamples[3].tether.toY);
    expect(travelSamples[0].tether.visible).toBe(true);
    expect(travelSamples[3].tether.visible).toBe(true);
    expect(midTetherLen).toBeLessThan(earlyTetherLen);

    const travelFrames = new Set(travelSamples.map((s) => s.frameIndex));
    expect(travelFrames.has(2)).toBe(true); // grip & launch
    expect(travelFrames.has(3)).toBe(true); // mid-air elastic pull
    expect(travelFrames.has(4)).toBe(true); // ascending swing
    expect(travelFrames.has(5)).toBe(true); // upper platform approach

    // Reduced-motion mode MUST STILL animate smoothly from origin -> dest along central axis (ZERO 0ms teleport!)
    const rmStart = sampleAt(0, true);
    const rmMid = sampleAt(570, true);
    const rmEnd = sampleAt(1150, true);
    expect(rmStart.y).toBe(originY);
    expect(rmStart.phase).toBe('anticipation');
    expect(rmMid.phase).toBe('travel');
    expect(rmMid.x).toBe(TOWER_AXIS_X_PX); // straight line (no lateral sway)
    expect(rmMid.airborneFactor).toBe(0);
    expect(rmMid.y).toBeLessThan(originY);
    expect(rmMid.y).toBeGreaterThan(destY);
    expect(rmEnd.completed).toBe(true);
    expect(rmEnd.y).toBe(destY);

    // Beat 6 (880..1139ms): grounded landing recovery at exact destination terrace
    const land0 = sampleAt(900);
    const land1 = sampleAt(1000);
    const land2 = sampleAt(1100);
    for (const s of [land0, land1, land2]) {
      expect(s.x).toBe(TOWER_AXIS_X_PX);
      expect(s.y).toBe(destY);
      expect(s.spriteOffsetY).toBe(0);
      expect(s.phase).toBe('land');
      expect(s.animation).toBe('land');
      expect(s.airborneFactor).toBe(0);
      expect(s.tether.visible).toBe(false);
      expect(s.completed).toBe(false);
    }
    expect([land0.frameIndex, land1.frameIndex, land2.frameIndex]).toEqual([0, 1, 2]);

    // Completion (>= 1140ms, well inside 1220ms solo pause): calm grounded idle
    const done = sampleAt(1160);
    expect(done.x).toBe(TOWER_AXIS_X_PX);
    expect(done.y).toBe(destY);
    expect(done.spriteOffsetY).toBe(0);
    expect(done.phase).toBe('idle');
    expect(done.animation).toBe('idle');
    expect(done.frameIndex).toBeUndefined();
    expect(done.tether.visible).toBe(false);
    expect(done.completed).toBe(true);

    // Lazy rAF clock + frame-delta clamping prevents main-thread stalls from skipping phases
    const firstTick = advanceAscentElapsedMs(0, null, 45200);
    expect(firstTick).toEqual({ elapsedMs: 0, lastTimestamp: 45200 });
    const normalTick = advanceAscentElapsedMs(firstTick.elapsedMs, firstTick.lastTimestamp, 45216.6);
    expect(normalTick.elapsedMs).toBeCloseTo(16.6, 1);
    const stallTick = advanceAscentElapsedMs(normalTick.elapsedMs, normalTick.lastTimestamp, 45650);
    expect(stallTick.elapsedMs).toBeCloseTo(16.6 + MAX_ASCENT_FRAME_DELTA_MS, 1);
  });

  it('computes exact gap-aware horizontal column centers and parabolic jump arc for mobile viewports', () => {
    // 390px phone viewport -> ~342px inner horizontal track width with 7 tiles & 6px gaps
    const trackWidth = 342;
    const c0 = getHorizontalColumnCenterPx(0, 7, trackWidth);
    const c1 = getHorizontalColumnCenterPx(1, 7, trackWidth);
    const c6 = getHorizontalColumnCenterPx(6, 7, trackWidth);

    // Column width = (342 - 36) / 7 = 43.714px -> symmetric left/right margin!
    expect(c0).toBeCloseTo(21.857, 2);
    expect(trackWidth - c6).toBeCloseTo(c0, 2);
    expect(c1 - c0).toBeCloseTo((trackWidth - 36) / 7 + 6, 2);

    const midHop = sampleAscentFrame({
      elapsedMs: 570,
      originX: c0,
      originY: HORIZONTAL_CHIBI_HEADROOM_PX + 1,
      destX: c1,
      destY: HORIZONTAL_CHIBI_HEADROOM_PX + 1,
      anticipationMs: 260,
      travelMs: 620,
      landingMs: 260,
      orientation: 'horizontal',
      isChibi: true,
    });
    expect(midHop.phase).toBe('travel');
    expect(midHop.x).toBeGreaterThan(c0);
    expect(midHop.x).toBeLessThan(c1);
    expect(midHop.y).toBeLessThan(HORIZONTAL_CHIBI_HEADROOM_PX + 1); // parabolic jump arc
    // Generous headroom guarantees even top of outstretched arm never clips negative
    expect(HORIZONTAL_CHIBI_HEADROOM_PX).toBeGreaterThanOrEqual(58);
  });

  it('supports frameIndexOverride in AvatarSprite without dual timers, renders behind-sprite elastic tether only for Luffy, never teleports on reduced-motion, and coordinates 1220ms Solo pause in GamePlayScreen', () => {
    for (const frame of [0, 1, 2, 3, 4, 5]) {
      const html = renderToStaticMarkup(
        React.createElement(AvatarSprite, {
          avatarId: PILOT_AVATAR_ID,
          animation: 'climb',
          size: 64,
          frameIndexOverride: frame,
        })
      );
      expect(html).toContain(`data-avatar-frame="${frame}"`);
      const expectedBgX = frame === 0 ? '0px' : `-${frame * 64}px`;
      expect(html).toContain(`background-position:${expectedBgX} -96px`);
    }

    const luffyTowerHtml = renderToStaticMarkup(
      React.createElement(TowerVisual, {
        tiers: SAMPLE_TIERS,
        variant: 'vertical',
        topicId: 'one-piece',
        gameMode: 'classic',
        activeAvatarId: PILOT_AVATAR_ID,
      })
    );
    expect(luffyTowerHtml).toContain('data-testid="tower-elastic-tether"');

    const classicTowerHtml = renderToStaticMarkup(
      React.createElement(TowerVisual, {
        tiers: SAMPLE_TIERS,
        variant: 'vertical',
        topicId: 'one-piece',
        gameMode: 'classic',
        activeAvatarId: DEFAULT_AVATAR_ID,
      })
    );
    expect(classicTowerHtml).not.toContain('data-testid="tower-elastic-tether"');

    const towerSrc = readFileSync(
      resolve(process.cwd(), 'src/components/TowerVisual.tsx'),
      'utf8'
    );
    expect(towerSrc).toContain('requestAnimationFrame');
    expect(towerSrc).toContain('cancelAnimationFrame');
    expect(towerSrc).toContain('translate3d(');
    expect(towerSrc).toContain('useLayoutEffect');
    expect(towerSrc).toContain('subscribePageVisibility');
    expect(towerSrc).toContain('(prefers-reduced-motion: reduce)');
    expect(towerSrc).toContain('advanceAscentElapsedMs');
    expect(towerSrc).toContain('frameIndexOverride={chibiFrameOverride}');
    // Must NEVER instant-snap on reducedMotion (calm straight-line rAF climb instead)
    expect(towerSrc).not.toContain('if (reducedMotion || isDocumentHidden()');
    // Must NEVER distort pixel-art roofs/pedestals or re-introduce 24px offset
    expect(towerSrc).not.toContain('preserveAspectRatio="none"');
    expect(towerSrc).not.toContain("paddingLeft: showcase ? undefined : '24px'");

    const gameplaySrc = readFileSync(
      resolve(process.cwd(), 'src/components/GamePlayScreen.tsx'),
      'utf8'
    );
    expect(gameplaySrc).toContain('}, 1220);');
    // Protected systems untouched: 30s floor timer reset + SELLADAS independent panel
    expect(gameplaySrc).toContain('resetFloorTimer()');
    expect(gameplaySrc).toContain('SELLADAS');
  });

  it('enforces a single 50% central axis, stepped widths over 212px pedestal, Floor 7 headroom clearance, and 10 distinct non-stretched pixel architectures', () => {
    expect(TOWER_STACK_WIDTH_PX).toBe(224);
    expect(TOWER_AXIS_X_PX).toBe(112);
    expect([...FLOOR_CHAMBER_WIDTHS_PX]).toEqual([140, 148, 156, 164, 172, 180, 188]);
    expect(PEDESTAL_WIDTH_PX).toBe(212);
    expect(PEDESTAL_WIDTH_PX).toBeGreaterThan(FLOOR_CHAMBER_WIDTHS_PX[6]);
    expect(TOP_CLIMBER_HEADROOM_PX).toBeGreaterThanOrEqual(28);

    // Floor 7 clearance: even full 60px frame (with stretched arm) stays strictly inside stack (>= 0)
    const luffyMetrics = getAvatarDisplayMetrics(
      getAvatarById(PILOT_AVATAR_ID),
      VERTICAL_CHIBI_WIDTH_PX,
      'climb'
    );
    const floor7TopPx = getVerticalFloorFeetY(0) - luffyMetrics.anchorY;
    expect(floor7TopPx).toBeGreaterThanOrEqual(0);

    // Verify 4-tier floor ornament progression across Floors 1..7
    expect(getFloorProgressionTier(1, 6)).toBe(1);
    expect(getFloorProgressionTier(2, 5)).toBe(1);
    expect(getFloorProgressionTier(3, 4)).toBe(2);
    expect(getFloorProgressionTier(4, 3)).toBe(2);
    expect(getFloorProgressionTier(5, 2)).toBe(2);
    expect(getFloorProgressionTier(6, 1)).toBe(3);
    expect(getFloorProgressionTier(7, 0)).toBe(4);

    // Representative topics covering ALL 10 distinct tower architectures
    const representativeTopics: readonly { topicId: string; expectedArch: string }[] = [
      { topicId: 'demon-slayer', expectedArch: 'pagoda' },
      { topicId: 'one-piece', expectedArch: 'pirate-mast' },
      { topicId: 'attack-on-titan', expectedArch: 'fortress-wall' },
      { topicId: 'naruto', expectedArch: 'shinobi-tower' },
      { topicId: 'ciencia-ficcion', expectedArch: 'cyber-spire' },
      { topicId: 'jujutsu-kaisen', expectedArch: 'cursed-shrine' },
      { topicId: 'my-hero-academia', expectedArch: 'arena-stadium' },
      { topicId: 'fullmetal-alchemist', expectedArch: 'alchemy-foundry' },
      { topicId: 'frieren', expectedArch: 'arcane-spire' },
      { topicId: 'jojos-bizarre-adventure', expectedArch: 'jojo-obelisk' },
    ];

    const pedestalSignatures = new Set<string>();
    const roofSignatures = new Set<string>();
    const ornamentSignatures = new Set<string>();

    for (const { topicId, expectedArch } of representativeTopics) {
      const html = renderToStaticMarkup(
        React.createElement(TowerVisual, {
          tiers: SAMPLE_TIERS,
          variant: 'vertical',
          topicId,
          gameMode: 'classic',
          activeAvatarId: PILOT_AVATAR_ID,
        })
      );
      expect(html).toContain(`data-tower-arch="${expectedArch}"`);
      expect(html).toContain('data-tower-axis="50%"');
      expect(html).toContain(`data-roof-arch="${expectedArch}"`);
      expect(html).toContain(`data-platform-arch="${expectedArch}"`);
      expect(html).toContain(`data-pedestal-arch="${expectedArch}"`);
      expect(html).toContain('data-floor-ornament-tier="1"');
      expect(html).toContain('data-floor-ornament-tier="2"');
      expect(html).toContain('data-floor-ornament-tier="3"');
      expect(html).toContain('data-floor-ornament-tier="4"');

      // Extract pedestal SVG inner rects to guarantee all 10 pedestals are genuinely distinct
      const pedestalMatch = html.match(
        new RegExp(`<svg[^>]*data-pedestal-arch="${expectedArch}"[^>]*>([\\s\\S]*?)<\\/svg>`)
      );
      expect(pedestalMatch).not.toBeNull();
      // Normalize colors so we test actual structural silhouette uniqueness, not just palette!
      const normalizedPedestalGeometry = pedestalMatch![1].replace(/fill="[^"]+"/g, 'fill="X"');
      pedestalSignatures.add(normalizedPedestalGeometry);

      const roofMatch = html.match(
        new RegExp(`<svg[^>]*data-roof-arch="${expectedArch}"[^>]*>([\\s\\S]*?)<\\/svg>`)
      );
      expect(roofMatch).not.toBeNull();
      const normalizedRoofGeometry = roofMatch![1].replace(/fill="[^"]+"/g, 'fill="X"');
      roofSignatures.add(normalizedRoofGeometry);

      const ornamentMatch = html.match(
        /<svg[^>]*data-floor-ornament-tier="4"[^>]*>([\s\S]*?)<\/svg>/
      );
      expect(ornamentMatch).not.toBeNull();
      const normalizedOrnamentGeometry = ornamentMatch![1].replace(/fill="[^"]+"/g, 'fill="X"');
      ornamentSignatures.add(normalizedOrnamentGeometry);
    }

    expect(pedestalSignatures.size).toBe(10);
    expect(roofSignatures.size).toBe(10);
    expect(ornamentSignatures.size).toBe(10);
  });

  it('removes repeated visible answer text from completed floors while preserving aria-label and Versus/Survival functional badges', () => {
    const completedTiers: TowerTierInfo[] = [
      { level: 1, status: 'completed', answer: 'UNIQUE_ANSWER_ONE_ZORO' },
      { level: 2, status: 'completed', answer: 'UNIQUE_ANSWER_TWO_NAMI' },
      { level: 3, status: 'active' },
      { level: 4, status: 'locked' },
      { level: 5, status: 'locked' },
      { level: 6, status: 'locked' },
      { level: 7, status: 'locked' },
    ];

    const soloHtml = renderToStaticMarkup(
      React.createElement(TowerVisual, {
        tiers: completedTiers,
        variant: 'vertical',
        topicId: 'one-piece',
        gameMode: 'classic',
        activeAvatarId: PILOT_AVATAR_ID,
      })
    );

    // Strip aria-label attributes and verify ZERO visible text nodes contain the repeated answer!
    const visibleHtmlWithoutAria = soloHtml.replace(/aria-label="[^"]*"/g, '');
    expect(visibleHtmlWithoutAria).not.toContain('UNIQUE_ANSWER_ONE_ZORO');
    expect(visibleHtmlWithoutAria).not.toContain('UNIQUE_ANSWER_TWO_NAMI');
    // Accessibility aria-label still preserves floor answer metadata
    expect(soloHtml).toContain('aria-label="Nivel 1: Completado, UNIQUE_ANSWER_ONE_ZORO"');

    // Versus functional team badges (R / A) remain visible
    const versusHtml = renderToStaticMarkup(
      React.createElement(TowerVisual, {
        tiers: [
          { level: 1, status: 'completed', team: 'red', answer: 'HIDDEN_VERSUS_ANS' },
          { level: 2, status: 'completed', team: 'blue', answer: 'HIDDEN_VERSUS_ANS_2' },
          { level: 3, status: 'active', team: 'red' },
          { level: 4, status: 'locked' },
          { level: 5, status: 'locked' },
          { level: 6, status: 'locked' },
          { level: 7, status: 'locked' },
        ],
        variant: 'vertical',
        topicId: 'one-piece',
        gameMode: 'versus',
        activeTeam: 'red',
      })
    );
    const versusVisible = versusHtml.replace(/aria-label="[^"]*"/g, '');
    expect(versusVisible).not.toContain('HIDDEN_VERSUS_ANS');
    expect(versusVisible).toContain('>R<');
    expect(versusVisible).toContain('>A<');

    // Survival functional playerCode badges remain visible
    const survivalHtml = renderToStaticMarkup(
      React.createElement(TowerVisual, {
        tiers: [
          { level: 1, status: 'completed', playerCode: 'J1', answer: 'HIDDEN_SURV_ANS' },
          { level: 2, status: 'active' },
          { level: 3, status: 'locked' },
          { level: 4, status: 'locked' },
          { level: 5, status: 'locked' },
          { level: 6, status: 'locked' },
          { level: 7, status: 'locked' },
        ],
        variant: 'vertical',
        topicId: 'one-piece',
        gameMode: 'survival',
        activePlayerColor: '#7FB5A4',
      })
    );
    const survivalVisible = survivalHtml.replace(/aria-label="[^"]*"/g, '');
    expect(survivalVisible).not.toContain('HIDDEN_SURV_ANS');
    expect(survivalVisible).toContain('>J1<');
  });
});

describe('Etapa 5 · Animated Avatar Preview Demo & Real-Match Victory Flow', () => {
  it('reproduces the full 7-step Luffy demonstration continuously via sampleAscentFrame with Gomu Gomu elastic tether, landing, victory loop, and clean idle reset', () => {
    const luffy = getAvatarById(PILOT_AVATAR_ID);
    const totalMs = getAvatarPreviewDurationMs(luffy);
    expect(totalMs).toBe(3260);

    const originX = 134;
    const originY = 230;
    const destX = 134;
    const destY = originY - luffy.previewProfile.climbDistancePx; // 146

    const sampleAt = (elapsedMs: number) =>
      sampleAvatarPreviewDemoFrame({
        avatar: luffy,
        elapsedMs,
        originX,
        originY,
        destX,
        destY,
      });

    // 1. Reposo inicial on lower platform (0..419ms)
    const idleStart0 = sampleAt(0);
    const idleStart1 = sampleAt(260);
    expect(idleStart0.phase).toBe('idle_start');
    expect(idleStart0.animation).toBe('idle');
    expect(idleStart0.y).toBe(originY);
    expect(idleStart0.activePlatform).toBe('lower');
    expect(idleStart0.tether.visible).toBe(false);
    expect(idleStart1.frameIndex).toBe(1); // cycles real idle frames

    // 2. Anticipación + Gomu Gomu elastic stretch toward upper platform (420..679ms)
    const antiCrouch = sampleAt(450);
    const antiStretch = sampleAt(620);
    expect(antiCrouch.phase).toBe('anticipation');
    expect(antiCrouch.animation).toBe('climb');
    expect(antiCrouch.y).toBe(originY);
    expect(antiStretch.frameIndex).toBe(1);
    expect(antiStretch.tether.visible).toBe(true);
    expect(antiStretch.tether.toY).toBeLessThan(antiStretch.tether.fromY);
    expect(sampleAt(670).tether.anchored).toBe(true);

    // 3 & 4. Escalada especial + desplazamiento físico continuo hacia la plataforma superior (680..1299ms)
    const climbSamples = [700, 800, 920, 1040, 1160, 1260].map(sampleAt);
    for (let i = 0; i < climbSamples.length; i += 1) {
      const s = climbSamples[i];
      expect(s.phase).toBe('travel');
      expect(s.animation).toBe('climb');
      expect(s.y).toBeLessThan(originY);
      expect(s.y).toBeGreaterThan(destY);
      if (i > 0) {
        expect(s.y).toBeLessThan(climbSamples[i - 1].y); // strictly continuous upward climb
      }
      if (s.tether.visible) {
        expect(s.tether.toY).toBeLessThan(s.tether.fromY);
      }
    }
    // Tether visibly contracts as Luffy rises
    const tetherStartLen = Math.abs(
      climbSamples[0].tether.fromY - climbSamples[0].tether.toY
    );
    const tetherMidLen = Math.abs(
      climbSamples[2].tether.fromY - climbSamples[2].tether.toY
    );
    expect(climbSamples[0].tether.visible).toBe(true);
    expect(climbSamples[2].tether.visible).toBe(true);
    expect(tetherMidLen).toBeLessThan(tetherStartLen);

    // 5. Aterrizaje firme en plataforma superior (1300..1559ms)
    const land0 = sampleAt(1320);
    const land1 = sampleAt(1430);
    const land2 = sampleAt(1530);
    for (const s of [land0, land1, land2]) {
      expect(s.phase).toBe('land');
      expect(s.animation).toBe('land');
      expect(s.x).toBe(destX);
      expect(s.y).toBe(destY);
      expect(s.spriteOffsetY).toBe(0);
      expect(s.tether.visible).toBe(false);
      expect(s.activePlatform).toBe('upper');
    }
    expect([land0.frameIndex, land1.frameIndex, land2.frameIndex]).toEqual([1, 2, 3]);

    // 6. Victoria completa sobre la plataforma superior (1560..2899ms)
    const victoryFrames = new Set(
      [1580, 1750, 1920, 2090, 2260].map((ms) => {
        const s = sampleAt(ms);
        expect(s.phase).toBe('victory');
        expect(s.animation).toBe('victory');
        expect(s.y).toBe(destY);
        expect(s.activePlatform).toBe('upper');
        expect(s.tether.visible).toBe(false);
        return s.frameIndex;
      })
    );
    expect(victoryFrames.size).toBeGreaterThanOrEqual(4); // cycles victory frames

    // 7. Reposo final y retorno limpio a la postura inicial (repeatable!)
    const idleEnd = sampleAt(2960);
    expect(idleEnd.phase).toBe('idle_end');
    expect(idleEnd.animation).toBe('idle');
    expect(idleEnd.completed).toBe(false);

    const finished = sampleAt(totalMs + 20);
    expect(finished.completed).toBe(true);
    expect(finished.phase).toBe('idle_start');
    expect(finished.animation).toBe('idle');
    expect(finished.x).toBe(originX);
    expect(finished.y).toBe(originY);
    expect(finished.activePlatform).toBe('lower');
    expect(finished.tether.visible).toBe(false);

    // Repeating from 0ms yields identical clean initial state
    expect(sampleAt(0)).toEqual(idleStart0);
    expect(getDemoPhaseLabel('victory')).toBe('¡VICTORIA!');
  });

  it('works generically for classic_climber and future catalog avatars without avatar-specific code in AvatarStoreScreen', () => {
    const classic = getAvatarById(DEFAULT_AVATAR_ID);
    const totalMs = getAvatarPreviewDurationMs(classic);
    expect(totalMs).toBeGreaterThan(2000);

    const anchor = getPreviewStageAnchor(classic);
    expect(anchor.width).toBe(classic.previewProfile.stageSpriteWidthPx);
    expect(anchor.anchorY).toBeGreaterThan(0);

    const climbSample = sampleAvatarPreviewDemoFrame({
      avatar: classic,
      elapsedMs: classic.previewProfile.idleLeadMs + classic.ascentProfile.anticipationMs + 220,
      originX: 134,
      originY: 230,
      destX: 134,
      destY: 146,
    });
    expect(climbSample.phase).toBe('travel');
    expect(climbSample.animation).toBe('climb');
    expect(climbSample.y).toBeLessThan(230);
    expect(climbSample.y).toBeGreaterThan(146);
    expect(climbSample.tether.visible).toBe(false); // no elastic tether for standard-leap

    const victorySample = sampleAvatarPreviewDemoFrame({
      avatar: classic,
      elapsedMs:
        classic.previewProfile.idleLeadMs +
        classic.ascentProfile.anticipationMs +
        classic.ascentProfile.travelMs +
        classic.ascentProfile.landingMs +
        120,
      originX: 134,
      originY: 230,
      destX: 134,
      destY: 146,
    });
    expect(victorySample.phase).toBe('victory');
    expect(victorySample.animation).toBe('victory');
    expect(victorySample.y).toBe(146);

    // Classic store render must NOT mount elastic tether
    const classicStoreHtml = renderToStaticMarkup(
      React.createElement(AvatarStoreScreen, {
        activeAvatarId: DEFAULT_AVATAR_ID,
        onSelectAvatar: () => {},
        onBack: () => {},
        onOpenSettings: () => {},
        soundEnabled: true,
        onToggleSound: () => {},
      })
    );
    expect(classicStoreHtml).toContain('data-testid="avatar-demo-btn"');
    expect(classicStoreHtml).not.toContain('data-testid="avatar-demo-elastic-tether"');

    // Enforce generic architecture, concurrency lock, avatar-switch cancel, unmount cleanup & real victory guards
    const storeSrc = readFileSync(
      resolve(process.cwd(), 'src/components/AvatarStoreScreen.tsx'),
      'utf8'
    );
    expect(storeSrc).not.toContain("'luffy_strawhat'");
    expect(storeSrc).not.toContain('"luffy_strawhat"');
    expect(storeSrc).toContain('sampleAvatarPreviewDemoFrame');
    expect(storeSrc).toContain('advanceAscentElapsedMs');
    expect(storeSrc).toContain('disabled={isDemoPlaying}');
    expect(storeSrc).toContain('if (demoSessionRef.current !== null || isDemoPlaying');
    expect(storeSrc).toContain('cancelDemoAndReset()');
    expect(storeSrc).toContain('cancelAnimationFrame');
    expect(storeSrc).toContain('subscribePageVisibility');

    const gameplaySrc = readFileSync(
      resolve(process.cwd(), 'src/components/GamePlayScreen.tsx'),
      'utf8'
    );
    expect(gameplaySrc).toContain('setCelebrateSummit(true)');
    expect(gameplaySrc).toContain('}, 1850);');
    expect(gameplaySrc).toContain('}, 1220);');
    expect(gameplaySrc).toContain('resetFloorTimer()');
  });
});

