import { ChiptuneAudioEngine } from './audio-engine.ts';
import {
  DEFAULT_AUDIO_SETTINGS,
  sanitizeAudioSettings,
} from './audio-settings.ts';
import { MENU_THEME_TRACK } from './tracks/menu-theme.ts';
import type {
  AudioSettingsState,
  ChiptuneTrackDefinition,
  TrackId,
} from './types.ts';

export function getMenuThemeTrack(): ChiptuneTrackDefinition {
  return MENU_THEME_TRACK;
}

const FADE_MS = 560;

/**
 * Single-track continuous 8-bit music manager for ANIME TOWER.
 * Plays THE TOWER THEME seamlessly across all screens without restarts,
 * while respecting volume, mute, autoplay unlock, pause dimming, and SFX ducking.
 */
export class MusicManager {
  private readonly engine: ChiptuneAudioEngine;
  private settings: AudioSettingsState = { ...DEFAULT_AUDIO_SETTINGS };
  private isPaused = false;
  private unlocked = false;
  private unlockListenersAttached = false;
  private lastGestureTime = 0;

  private readonly handleUserGesture = (): void => {
    this.lastGestureTime = Date.now();
    if (this.isMusicAudible()) {
      void this.unlockFromUserGesture();
    }
  };

  constructor(engine = new ChiptuneAudioEngine()) {
    this.engine = engine;
  }

  public getDesiredTrackId(): TrackId {
    return 'menu';
  }

  public getActiveSessionKey(): string | null {
    return this.engine.getActiveSessionKey();
  }

  public isMusicAudible(): boolean {
    return (
      this.settings.musicEnabled &&
      !this.settings.masterMuted &&
      this.settings.musicVolume > 0.001
    );
  }

  /**
   * Attaches passive first-interaction listeners so browsers unlock Web Audio
   * cleanly without console warnings or autoplay rejections.
   */
  public initAutoplayUnlock(): void {
    if (typeof window === 'undefined' || this.unlockListenersAttached) return;
    this.unlockListenersAttached = true;

    const opts: AddEventListenerOptions = { capture: true, passive: true };
    window.addEventListener('pointerdown', this.handleUserGesture, opts);
    window.addEventListener('keydown', this.handleUserGesture, opts);
    window.addEventListener('touchstart', this.handleUserGesture, opts);
  }

  public async unlockFromUserGesture(): Promise<boolean> {
    if (!this.isMusicAudible()) {
      return false;
    }

    const running = await this.engine.resumeIfSuspended();
    if (!running) return false;

    this.unlocked = true;
    this.detachUnlockListeners();

    this.engine.setVolume(this.settings.musicVolume, false);
    this.engine.setPausedAttenuation(this.isPaused);
    this.syncPlayback(FADE_MS);
    return true;
  }

  public applySettings(next: Partial<AudioSettingsState>): void {
    this.settings = sanitizeAudioSettings(next);

    const muted = !this.settings.musicEnabled || this.settings.masterMuted;
    this.engine.setVolume(this.settings.musicVolume, muted);

    if (muted || this.settings.musicVolume <= 0.001) {
      this.engine.stopAll(260);
      return;
    }

    if (this.unlocked || this.engine.isContextRunning()) {
      this.unlocked = true;
      this.syncPlayback(420);
    } else if (typeof window !== 'undefined') {
      this.initAutoplayUnlock();
      if (Date.now() - this.lastGestureTime < 500) {
        void this.unlockFromUserGesture();
      }
    }
  }

  public setPaused(paused: boolean): void {
    this.isPaused = paused;
    this.engine.setPausedAttenuation(paused);
  }

  public duckForSfx(durationMs = 240, depth = 0.68): void {
    if (!this.isMusicAudible()) return;
    this.engine.duckTemporarily(durationMs, depth);
  }

  public dispose(): void {
    this.detachUnlockListeners();
    this.engine.dispose();
    this.unlocked = false;
  }

  private syncPlayback(fadeMs: number): void {
    if (!this.isMusicAudible()) {
      this.engine.stopAll(260);
      return;
    }

    if (!this.unlocked && !this.engine.isContextRunning()) {
      this.initAutoplayUnlock();
      return;
    }

    if (this.engine.getActiveSessionKey() !== 'menu') {
      this.engine.playTrack(MENU_THEME_TRACK, fadeMs);
    }
  }

  private detachUnlockListeners(): void {
    if (typeof window === 'undefined' || !this.unlockListenersAttached) return;
    this.unlockListenersAttached = false;
    const opts: AddEventListenerOptions = { capture: true };
    window.removeEventListener('pointerdown', this.handleUserGesture, opts);
    window.removeEventListener('keydown', this.handleUserGesture, opts);
    window.removeEventListener('touchstart', this.handleUserGesture, opts);
  }
}

export const musicManager = new MusicManager();
