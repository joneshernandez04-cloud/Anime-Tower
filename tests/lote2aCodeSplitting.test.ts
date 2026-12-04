import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  probeBackendHealth as probeFromApi,
  resetApiNetworkStateForTests,
} from '../src/services/api';
import { probeBackendHealth as probeFromNetworkHealth } from '../src/services/networkHealth';

describe('Etapa 4 Lote 2A — Code-splitting, aislamiento de chunks y limpieza de recursos', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    resetApiNetworkStateForTests();
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('1. App.tsx mantiene TitleScreen inmediato y difiere pantallas secundarias y modales con React.lazy, Suspense y LazyRouteBoundary', () => {
    const appSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/App.tsx'),
      'utf8'
    );

    // TitleScreen stays eager for zero-flash initial render
    expect(appSrc).toContain("import { TitleScreen } from './components/TitleScreen';");

    const lazyTargets = [
      'ModeSelector',
      'TopicSelector',
      'TopicRouletteScreen',
      'VersusSetupScreen',
      'SurvivalSetupScreen',
      'GamePlayScreen',
      'VersusPlayScreen',
      'SurvivalPlayScreen',
      'OnlineRoomScreen',
      'ResultsScreen',
      'VersusResultsScreen',
      'SurvivalResultsScreen',
      'StatsModal',
      'HowToPlayModal',
      'SettingsModal',
    ];

    for (const symbol of lazyTargets) {
      expect(appSrc, `${symbol} must be declared with React.lazy`).toMatch(
        new RegExp(`const\\s+${symbol}\\s*=\\s*lazy\\(`)
      );
      expect(appSrc, `${symbol} must not be statically imported`).not.toMatch(
        new RegExp(`import\\s*\\{[^}]*\\b${symbol}\\b[^}]*\\}\\s*from`)
      );
    }

    expect(appSrc).toContain('<Suspense');
    expect(appSrc).toContain('<LazyRouteBoundary');
    expect(appSrc).toContain('<ScreenLoadingFallback');
    expect(appSrc).toContain('<ModalLoadingFallback');
  });

  it('2. OnlineRoomScreen está desacoplado de src/services/api y del banco local de preguntas', () => {
    const onlineSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/OnlineRoomScreen.tsx'),
      'utf8'
    );

    expect(onlineSrc).toContain("from '../services/networkHealth'");
    expect(onlineSrc).not.toContain("from '../services/api'");
    expect(onlineSrc).not.toContain("from '../game/questionBank'");
    expect(onlineSrc).not.toContain("from '../game/infiniteEngine'");
  });

  it('3. Recurso huérfano de 569 KB eliminado y fondos activos preservados con decoding="async" y fetchPriority', () => {
    const orphanPath = path.resolve(
      process.cwd(),
      'src/assets/images/title_tower_bg_1795565875105.jpg'
    );
    expect(fs.existsSync(orphanPath)).toBe(false);

    const activeBackdrops = [
      'src/assets/images/pixel_bg_title_1795609658394.jpg',
      'src/assets/images/pixel_bg_select_1795609660718.jpg',
      'src/assets/images/pixel_bg_arena_1795609659778.jpg',
    ];
    for (const rel of activeBackdrops) {
      expect(fs.existsSync(path.resolve(process.cwd(), rel)), `${rel} must exist`).toBe(
        true
      );
    }

    const backdropSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pixel/PixelSceneBackdrop.tsx'),
      'utf8'
    );
    expect(backdropSrc).toContain('decoding="async"');
    expect(backdropSrc).toContain("fetchPriority={variant === 'title' ? 'high' : 'auto'}");
  });

  it('4. networkHealth se reexporta desde api.ts con compatibilidad exacta para probeBackendHealth', async () => {
    expect(probeFromApi).toBe(probeFromNetworkHealth);

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
    }) as unknown as typeof fetch;

    const ok = await probeFromNetworkHealth();
    expect(ok).toBe(true);
    expect(globalThis.fetch).toHaveBeenCalledWith(
      '/api/health',
      expect.objectContaining({ method: 'GET', cache: 'no-store' })
    );
  });
});
