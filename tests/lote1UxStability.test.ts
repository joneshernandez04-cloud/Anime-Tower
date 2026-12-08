import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChiptuneAudioEngine } from '../src/audio/audio-engine';
import { getMenuThemeTrack, MusicManager } from '../src/audio/music-manager';
import {
  getPageVisibilitySubscriberCount,
  isPageVisibilityDomListenerAttached,
  subscribePageVisibility,
} from '../src/hooks/pageVisibility';
import { createShakeController } from '../src/hooks/useShakeAnimation';
import {
  createTwoStepConfirmController,
  DEFAULT_CONFIRM_TIMEOUT_MS,
} from '../src/hooks/useTwoStepConfirm';

function createFakeDomEnvironment() {
  let hidden = false;
  const docListeners = new Map<string, Set<EventListener>>();
  const winListeners = new Map<string, Set<EventListener>>();
  const addDocSpy = vi.fn((type: string, fn: EventListener) => {
    if (!docListeners.has(type)) docListeners.set(type, new Set());
    docListeners.get(type)!.add(fn);
  });
  const removeDocSpy = vi.fn((type: string, fn: EventListener) => {
    docListeners.get(type)?.delete(fn);
  });
  const addWinSpy = vi.fn((type: string, fn: EventListener) => {
    if (!winListeners.has(type)) winListeners.set(type, new Set());
    winListeners.get(type)!.add(fn);
  });
  const removeWinSpy = vi.fn((type: string, fn: EventListener) => {
    winListeners.get(type)?.delete(fn);
  });

  const fakeDocument = {
    get hidden() {
      return hidden;
    },
    addEventListener: addDocSpy,
    removeEventListener: removeDocSpy,
  };

  const fakeWindow = {
    addEventListener: addWinSpy,
    removeEventListener: removeWinSpy,
  };

  const setHidden = (next: boolean) => {
    hidden = next;
    for (const fn of Array.from(docListeners.get('visibilitychange') ?? [])) {
      fn({ type: 'visibilitychange' } as Event);
    }
  };

  return {
    fakeDocument,
    fakeWindow,
    addDocSpy,
    removeDocSpy,
    addWinSpy,
    removeWinSpy,
    setHidden,
    getDocListenerCount: (type: string) => docListeners.get(type)?.size ?? 0,
    getWinListenerCount: (type: string) => winListeners.get(type)?.size ?? 0,
  };
}

function createFakeAudioContextClass() {
  const createdContexts: Array<{
    state: AudioContextState;
    currentTime: number;
    suspend: ReturnType<typeof vi.fn>;
    resume: ReturnType<typeof vi.fn>;
    close: ReturnType<typeof vi.fn>;
    oscillatorCount: number;
  }> = [];

  class FakeAudioContext {
    public state: AudioContextState = 'running';
    public currentTime = 0;
    public sampleRate = 44100;
    public destination = {};
    public oscillatorCount = 0;

    public suspend = vi.fn(async () => {
      this.state = 'suspended';
    });

    public resume = vi.fn(async () => {
      this.state = 'running';
    });

    public close = vi.fn(async () => {
      this.state = 'closed';
    });

    constructor() {
      createdContexts.push(this);
    }

    public createGain() {
      return {
        gain: {
          value: 1,
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
          setTargetAtTime: vi.fn(),
          cancelScheduledValues: vi.fn(),
        },
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
    }

    public createBiquadFilter() {
      return {
        type: 'lowpass',
        frequency: { setValueAtTime: vi.fn() },
        Q: { setValueAtTime: vi.fn() },
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
    }

    public createPeriodicWave() {
      return {};
    }

    public createBuffer(_ch: number, len: number) {
      return {
        getChannelData: () => new Float32Array(len),
      };
    }

    public createOscillator() {
      this.oscillatorCount += 1;
      return {
        type: 'triangle',
        frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        setPeriodicWave: vi.fn(),
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
    }

    public createBufferSource() {
      return {
        buffer: null,
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
    }
  }

  return { FakeAudioContext, createdContexts };
}

describe('Etapa 4 Lote 1 — Estabilidad de formulario, rendición en 2 pasos y visibilidad', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('1. Estabilidad de formulario e <input>: elimina key={shake*} en las 4 pantallas de juego y reanima sin desmontar', () => {
    const playScreens = [
      'src/components/GamePlayScreen.tsx',
      'src/components/VersusPlayScreen.tsx',
      'src/components/SurvivalPlayScreen.tsx',
      'src/components/OnlineRoomScreen.tsx',
    ];

    for (const relPath of playScreens) {
      const content = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
      expect(content, `${relPath} must not remount <form> with key={shake*}`).not.toMatch(
        /key=\{\s*shake(?:Trigger|Key)\s*\}/
      );
      expect(content, `${relPath} must use useShakeAnimation`).toContain(
        'useShakeAnimation('
      );
      expect(content, `${relPath} must preserve animate-shake feedback`).toContain(
        "'animate-shake'"
      );
    }

    // Verify controller toggles class cleanly, supports rapid consecutive wrong answers, and cleans up on dispose
    vi.useFakeTimers();
    const states: boolean[] = [];
    const controller = createShakeController((shaking) => states.push(shaking), 260);

    expect(controller.isShaking()).toBe(false);
    controller.trigger();
    expect(controller.isShaking()).toBe(true);

    // Rapid second wrong answer mid-animation resets briefly for 1 frame and restarts cleanly
    vi.advanceTimersByTime(100);
    controller.trigger();
    expect(controller.isShaking()).toBe(false);
    vi.advanceTimersByTime(20);
    expect(controller.isShaking()).toBe(true);

    // Finishes cleanly after 260ms
    vi.advanceTimersByTime(260);
    expect(controller.isShaking()).toBe(false);

    // Unmount/dispose clears active timer immediately
    controller.trigger();
    expect(controller.isShaking()).toBe(true);
    controller.dispose();
    expect(controller.isShaking()).toBe(false);
    expect(states.length).toBeGreaterThanOrEqual(4);
  });

  it('2. Confirmación en dos pasos para rendición online: arma al 1.er toque, confirma al 2.º y caduca en 3s', () => {
    vi.useFakeTimers();
    const onForfeit = vi.fn();
    const transitions: boolean[] = [];
    const confirm = createTwoStepConfirmController(
      DEFAULT_CONFIRM_TIMEOUT_MS,
      (v) => transitions.push(v)
    );

    expect(DEFAULT_CONFIRM_TIMEOUT_MS).toBe(3000);
    expect(confirm.isConfirming()).toBe(false);

    // 1st tap only arms confirmation — NEVER forfeits immediately
    expect(confirm.press(onForfeit)).toBe('armed');
    expect(confirm.isConfirming()).toBe(true);
    expect(onForfeit).not.toHaveBeenCalled();

    // Auto-expires cleanly after 3 seconds without forfeiting
    vi.advanceTimersByTime(3000);
    expect(confirm.isConfirming()).toBe(false);
    expect(onForfeit).not.toHaveBeenCalled();

    // After expiration, a new tap must arm again (not forfeit)
    expect(confirm.press(onForfeit)).toBe('armed');
    expect(confirm.isConfirming()).toBe(true);
    expect(onForfeit).not.toHaveBeenCalled();

    // 2nd tap within 3 seconds confirms and executes forfeit exactly once
    vi.advanceTimersByTime(1200);
    expect(confirm.press(onForfeit)).toBe('confirmed');
    expect(confirm.isConfirming()).toBe(false);
    expect(onForfeit).toHaveBeenCalledTimes(1);

    // Cancel clears armed state before expiration
    expect(confirm.press(onForfeit)).toBe('armed');
    confirm.cancel();
    expect(confirm.isConfirming()).toBe(false);
    vi.advanceTimersByTime(3500);
    expect(onForfeit).toHaveBeenCalledTimes(1);

    // Verify OnlineRoomScreen renders Rendirse button and modal confirmation before calling forfeitTurn
    const onlineSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/OnlineRoomScreen.tsx'),
      'utf8'
    );
    expect(onlineSrc).toContain('online-forfeit-btn');
    expect(onlineSrc).toContain('online-forfeit-confirm-modal');
    expect(onlineSrc).toContain('online-forfeit-confirm-btn');
    expect(onlineSrc).toContain('clientRef.current?.forfeitTurn();');
  });

  it('3. Visibilidad en ChiptuneAudioEngine + MusicManager: suspende sin reiniciar, respeta silencio y no acumula listeners', async () => {
    vi.useFakeTimers();
    const dom = createFakeDomEnvironment();
    const { FakeAudioContext, createdContexts } = createFakeAudioContextClass();

    vi.stubGlobal('document', dom.fakeDocument);
    vi.stubGlobal('window', {
      ...dom.fakeWindow,
      AudioContext: FakeAudioContext,
    });

    const engine = new ChiptuneAudioEngine();
    const manager = new MusicManager(engine);

    // Calling initAutoplayUnlock repeatedly must NEVER duplicate DOM listeners
    manager.initAutoplayUnlock();
    manager.initAutoplayUnlock();
    manager.initAutoplayUnlock();
    expect(dom.getDocListenerCount('visibilitychange')).toBe(1);
    expect(dom.getWinListenerCount('pointerdown')).toBe(1);
    expect(dom.getWinListenerCount('keydown')).toBe(1);
    expect(dom.getWinListenerCount('touchstart')).toBe(1);

    // Start music via settings after unlock
    manager.applySettings({
      musicEnabled: true,
      musicVolume: 0.35,
      masterMuted: false,
    });
    const unlocked = await manager.unlockFromUserGesture();
    expect(unlocked).toBe(true);
    expect(createdContexts).toHaveLength(1);
    const ctx = createdContexts[0];
    expect(manager.getActiveSessionKey()).toBe(getMenuThemeTrack().id);

    const playTrackSpy = vi.spyOn(engine, 'playTrack');

    // Switch tab to hidden -> suspends AudioContext and stops 35ms scheduler loop
    dom.setHidden(true);
    await Promise.resolve();
    expect(ctx.suspend).toHaveBeenCalledTimes(1);
    expect(ctx.state).toBe('suspended');
    expect(engine.isBackgroundSuspended()).toBe(true);
    expect(manager.getActiveSessionKey()).toBe('menu');

    // While hidden, advancing time must NOT schedule new oscillators
    const oscBeforeHiddenWait = ctx.oscillatorCount;
    ctx.currentTime += 2;
    vi.advanceTimersByTime(1000);
    expect(ctx.oscillatorCount).toBe(oscBeforeHiddenWait);

    // Return to visible tab -> resumes seamlessly WITHOUT calling playTrack (no song restart)
    dom.setHidden(false);
    await Promise.resolve();
    expect(ctx.resume).toHaveBeenCalledTimes(1);
    expect(ctx.state).toBe('running');
    expect(engine.isBackgroundSuspended()).toBe(false);
    expect(playTrackSpy).not.toHaveBeenCalled();

    // User mutes audio explicitly -> hiding & returning must NEVER unmute or resume audio
    manager.applySettings({
      musicEnabled: true,
      musicVolume: 0.35,
      masterMuted: true,
    });
    const resumeCallsBeforeMuteCycle = ctx.resume.mock.calls.length;
    dom.setHidden(true);
    await Promise.resolve();
    dom.setHidden(false);
    await Promise.resolve();
    expect(ctx.resume.mock.calls.length).toBe(resumeCallsBeforeMuteCycle);
    expect(manager.isMusicAudible()).toBe(false);

    // Dispose cleans up all listeners cleanly
    manager.dispose();
    expect(dom.getDocListenerCount('visibilitychange')).toBe(0);
    expect(getPageVisibilitySubscriberCount()).toBe(0);
    expect(isPageVisibilityDomListenerAttached()).toBe(false);
  });

  it('4. Suscripción compartida de visibilitychange: 1 solo listener DOM para N componentes y limpieza total', () => {
    const dom = createFakeDomEnvironment();
    vi.stubGlobal('document', dom.fakeDocument);

    const received: boolean[] = [];
    const unsubs = Array.from({ length: 8 }, () =>
      subscribePageVisibility((hidden) => received.push(hidden))
    );

    expect(getPageVisibilitySubscriberCount()).toBe(8);
    expect(isPageVisibilityDomListenerAttached()).toBe(true);
    expect(dom.addDocSpy).toHaveBeenCalledTimes(1);
    expect(dom.getDocListenerCount('visibilitychange')).toBe(1);

    dom.setHidden(true);
    expect(received).toHaveLength(8);
    expect(received.every((v) => v === true)).toBe(true);

    // Double-unsubscribing must be idempotent and safe
    unsubs[0]();
    unsubs[0]();
    expect(getPageVisibilitySubscriberCount()).toBe(7);
    expect(dom.getDocListenerCount('visibilitychange')).toBe(1);

    for (let i = 1; i < unsubs.length; i += 1) {
      unsubs[i]();
    }

    expect(getPageVisibilitySubscriberCount()).toBe(0);
    expect(isPageVisibilityDomListenerAttached()).toBe(false);
    expect(dom.removeDocSpy).toHaveBeenCalledTimes(1);
    expect(dom.getDocListenerCount('visibilitychange')).toBe(0);
  });

  it('5. Silenciar mientras la pestaña está oculta impide reanudar al volver y los bucles visuales usan visibilidad compartida', async () => {
    vi.useFakeTimers();
    const dom = createFakeDomEnvironment();
    const { FakeAudioContext, createdContexts } = createFakeAudioContextClass();

    vi.stubGlobal('document', dom.fakeDocument);
    vi.stubGlobal('window', {
      ...dom.fakeWindow,
      AudioContext: FakeAudioContext,
    });

    const engine = new ChiptuneAudioEngine();
    const manager = new MusicManager(engine);
    manager.initAutoplayUnlock();
    manager.applySettings({
      musicEnabled: true,
      musicVolume: 0.4,
      masterMuted: false,
    });
    await manager.unlockFromUserGesture();
    const ctx = createdContexts[0];

    // Hide tab while music is playing
    dom.setHidden(true);
    await Promise.resolve();
    expect(ctx.state).toBe('suspended');

    // User disables music while hidden
    manager.applySettings({
      musicEnabled: false,
      musicVolume: 0.4,
      masterMuted: false,
    });
    const resumeBeforeReturn = ctx.resume.mock.calls.length;

    // Returning to visible MUST NOT resume audio
    dom.setHidden(false);
    await Promise.resolve();
    expect(ctx.resume.mock.calls.length).toBe(resumeBeforeReturn);
    expect(manager.isMusicAudible()).toBe(false);

    manager.dispose();

    // Verify animated pixel loops subscribe and clean up via shared visibility helper
    // (TitleScreen now renders static Anime Tower via TowerScene with zero showcase interval)
    const visualFiles = [
      'src/pixel/PixelSceneBackdrop.tsx',
      'src/pixel/PixelSprite.tsx',
    ];
    for (const relPath of visualFiles) {
      const content = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
      expect(content, `${relPath} must use subscribePageVisibility`).toContain(
        'subscribePageVisibility('
      );
      expect(content, `${relPath} must unsubscribe on cleanup`).toContain(
        'unsubscribeVisibility()'
      );
      expect(content, `${relPath} must guard against duplicate intervals`).toContain(
        'if (intervalId !== null || isDocumentHidden()) return;'
      );
    }
  });

  it('6. Regresión Agente 3: silenciar -> ocultar pestaña -> volver -> reactivar sonido reanuda AudioContext y scheduler', async () => {
    vi.useFakeTimers();
    const dom = createFakeDomEnvironment();
    const { FakeAudioContext, createdContexts } = createFakeAudioContextClass();

    vi.stubGlobal('document', dom.fakeDocument);
    vi.stubGlobal('window', {
      ...dom.fakeWindow,
      AudioContext: FakeAudioContext,
    });

    const engine = new ChiptuneAudioEngine();
    const manager = new MusicManager(engine);
    manager.initAutoplayUnlock();
    manager.applySettings({
      musicEnabled: true,
      musicVolume: 0.4,
      masterMuted: false,
    });
    await manager.unlockFromUserGesture();
    const ctx = createdContexts[0];
    expect(ctx.state).toBe('running');

    // 1) User mutes in foreground, then hides tab (suspends idle AudioContext)
    manager.applySettings({
      musicEnabled: true,
      musicVolume: 0.4,
      masterMuted: true,
    });
    dom.setHidden(true);
    await Promise.resolve();
    expect(ctx.state).toBe('suspended');
    expect(engine.isBackgroundSuspended()).toBe(true);

    // 2) User returns to foreground while still muted -> stays silent, clears background flag
    dom.setHidden(false);
    await Promise.resolve();
    expect(ctx.state).toBe('suspended');
    expect(engine.isBackgroundSuspended()).toBe(false);
    expect(manager.getActiveSessionKey()).toBeNull();

    const flushMicrotasks = async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    };

    // 3) User unmutes in foreground -> must resume AudioContext and start track cleanly
    manager.applySettings({
      musicEnabled: true,
      musicVolume: 0.4,
      masterMuted: false,
    });
    await flushMicrotasks();
    expect(ctx.state).toBe('running');
    expect(engine.isBackgroundSuspended()).toBe(false);
    expect(manager.getActiveSessionKey()).toBe('menu');

    // Verify scheduler actually pumps new oscillators over subsequent beats after unmuting
    const oscBefore = ctx.oscillatorCount;
    for (let tick = 0; tick < 5; tick += 1) {
      ctx.currentTime += 0.12;
      vi.advanceTimersByTime(40);
    }
    expect(ctx.oscillatorCount).toBeGreaterThan(oscBefore);

    // 4) Unmuting while tab is hidden must wait until visible, then resume cleanly
    manager.applySettings({
      musicEnabled: true,
      musicVolume: 0.4,
      masterMuted: true,
    });
    dom.setHidden(true);
    await flushMicrotasks();
    expect(ctx.state).toBe('suspended');

    manager.applySettings({
      musicEnabled: true,
      musicVolume: 0.4,
      masterMuted: false,
    });
    await flushMicrotasks();
    // Still hidden -> must remain suspended
    expect(ctx.state).toBe('suspended');

    dom.setHidden(false);
    await flushMicrotasks();
    expect(ctx.state).toBe('running');
    expect(manager.getActiveSessionKey()).toBe('menu');

    manager.dispose();
  });
});

