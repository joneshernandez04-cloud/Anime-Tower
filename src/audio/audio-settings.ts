import type { AudioSettingsState } from './types.ts';

const AUDIO_SETTINGS_KEY = 'anime_tower_audio_settings_v1';

export const DEFAULT_MUSIC_VOLUME = 0.25; // Moderate 25% default (within 20%-30% spec)

export const DEFAULT_AUDIO_SETTINGS: AudioSettingsState = {
  musicEnabled: true,
  musicVolume: DEFAULT_MUSIC_VOLUME,
  soundEnabled: true,
  masterMuted: false,
};

export function clampMusicVolume(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_MUSIC_VOLUME;
  return Math.max(0, Math.min(1, Math.round(num * 100) / 100));
}

export function sanitizeAudioSettings(
  partial: Partial<AudioSettingsState> | null | undefined
): AudioSettingsState {
  if (!partial) {
    return { ...DEFAULT_AUDIO_SETTINGS };
  }
  return {
    musicEnabled:
      typeof partial.musicEnabled === 'boolean'
        ? partial.musicEnabled
        : DEFAULT_AUDIO_SETTINGS.musicEnabled,
    musicVolume:
      partial.musicVolume !== undefined
        ? clampMusicVolume(partial.musicVolume)
        : DEFAULT_AUDIO_SETTINGS.musicVolume,
    soundEnabled:
      typeof partial.soundEnabled === 'boolean'
        ? partial.soundEnabled
        : DEFAULT_AUDIO_SETTINGS.soundEnabled,
    masterMuted:
      typeof partial.masterMuted === 'boolean'
        ? partial.masterMuted
        : DEFAULT_AUDIO_SETTINGS.masterMuted,
  };
}

function getSafeStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function loadAudioSettings(): AudioSettingsState {
  const storage = getSafeStorage();
  if (!storage) return { ...DEFAULT_AUDIO_SETTINGS };
  try {
    const raw = storage.getItem(AUDIO_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_AUDIO_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AudioSettingsState>;
    return sanitizeAudioSettings(parsed);
  } catch {
    return { ...DEFAULT_AUDIO_SETTINGS };
  }
}

export function saveAudioSettings(settings: AudioSettingsState): void {
  const storage = getSafeStorage();
  if (!storage) return;
  try {
    storage.setItem(
      AUDIO_SETTINGS_KEY,
      JSON.stringify(sanitizeAudioSettings(settings))
    );
  } catch {
    // Ignore storage quota errors gracefully
  }
}
