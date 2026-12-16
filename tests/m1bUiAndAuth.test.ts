import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ModeSelector } from '../src/components/ModeSelector';
import { SettingsModal } from '../src/components/Modals';
import { OnlineRoomScreen } from '../src/components/OnlineRoomScreen';
import { WelcomeScreen } from '../src/components/WelcomeScreen';
import {
  createEmptyStats,
  DEFAULT_SETTINGS,
  DEFAULT_VERSUS_SESSION,
  loadSettings,
  saveSettings,
} from '../src/game/storage';
import type { AuthSessionState } from '../src/services/persistenceApi';

function readProjectFile(relPath: string): string {
  return readFileSync(resolve(process.cwd(), relPath), 'utf8');
}

class MemoryStorage implements Storage {
  private readonly store = new Map<string, string>();
  get length(): number {
    return this.store.size;
  }
  clear(): void {
    this.store.clear();
  }
  getItem(key: string): string | null {
    return this.store.has(key) ? this.store.get(key)! : null;
  }
  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.store.delete(key);
  }
  setItem(key: string, value: string): void {
    this.store.set(key, value);
  }
}

const GUEST_SESSION: AuthSessionState = {
  authenticated: false,
  mode: 'guest',
  persistenceEnabled: true,
  googleAuthEnabled: true,
  googleClientId: 'test-client-id',
  player: null,
};

const AUTH_PENDING_USERNAME_SESSION: AuthSessionState = {
  authenticated: true,
  mode: 'account',
  persistenceEnabled: true,
  googleAuthEnabled: true,
  googleClientId: 'test-client-id',
  player: {
    id: 'p-1',
    username: 'user_temp123',
    displayName: 'User Temp',
    email: 'user@example.com',
    hasGoogleLinked: true,
    hasPassword: false,
    needsUsernameSetup: true,
    freeUsernameChangesUsed: 0,
    canChangeUsernameFree: true,
    usernameChangedAt: null,
    role: 'player',
    createdAt: '2026-01-01T00:00:00.000Z',
    lastLoginAt: null,
  },
};

describe('M1-B · WelcomeScreen, Auth Gate, ModeSelector, SettingsModal & OnlineRoomScreen', () => {
  const originalLocalStorage = globalThis.localStorage;
  const originalWindow = (globalThis as { window?: unknown }).window;

  beforeEach(() => {
    const storage = new MemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'window', {
      value: {
        localStorage: storage,
        addEventListener: () => {},
        removeEventListener: () => {},
      },
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    if (originalLocalStorage) {
      Object.defineProperty(globalThis, 'localStorage', {
        value: originalLocalStorage,
        configurable: true,
        writable: true,
      });
    }
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      Object.defineProperty(globalThis, 'window', {
        value: originalWindow,
        configurable: true,
        writable: true,
      });
    }
  });

  it('renders WelcomeScreen loading state without flashing guest or auth actions', () => {
    const html = renderToStaticMarkup(
      React.createElement(WelcomeScreen, {
        mode: 'loading',
        authSession: GUEST_SESSION,
        onAuthenticated: () => {},
        onUsernameConfigured: () => {},
        onContinueAsGuest: () => {},
      })
    );

    expect(html).toContain('COMPROBANDO SESIÓN...');
    expect(html).not.toContain('Modo invitado');
    expect(html).not.toContain('ACCESO RÁPIDO CON GOOGLE');
  });

  it('renders WelcomeScreen auth state with Google, email login/register options, and guest entry', () => {
    const html = renderToStaticMarkup(
      React.createElement(WelcomeScreen, {
        mode: 'auth',
        authSession: GUEST_SESSION,
        onAuthenticated: () => {},
        onUsernameConfigured: () => {},
        onContinueAsGuest: () => {},
      })
    );

    expect(html).toContain('ANIME TOWER');
    expect(html).toContain('ACCESO RÁPIDO CON GOOGLE');
    expect(html).toContain('INICIAR SESIÓN');
    expect(html).toContain('CREAR CUENTA');
    expect(html).toContain('Modo invitado');
    // Should not show both login and register forms simultaneously
    expect(html).not.toContain('Crear cuenta y guardar progreso');
  });

  it('renders mandatory username setup without guest bypass when needsUsernameSetup is true', () => {
    const html = renderToStaticMarkup(
      React.createElement(WelcomeScreen, {
        mode: 'username-setup',
        authSession: AUTH_PENDING_USERNAME_SESSION,
        onAuthenticated: () => {},
        onUsernameConfigured: () => {},
        onContinueAsGuest: () => {},
      })
    );

    expect(html).toContain('ELIGE TU NOMBRE DE USUARIO');
    expect(html).toContain('3–24 caracteres');
    expect(html).toContain('CONFIRMAR NOMBRE DE USUARIO');
    expect(html).not.toContain('Modo invitado');
  });

  it('enforces authResolved, mandatory username setup, and ?room= compatibility in App.tsx', () => {
    const appSrc = readProjectFile('src/App.tsx');

    expect(appSrc).toContain('const [authResolved, setAuthResolved] = useState(false);');
    expect(appSrc).toContain('readRoomCodeFromLocation()');
    expect(appSrc).toContain('if (!authResolved)');
    expect(appSrc).toContain('if (needsMandatoryUsernameSetup)');
    // Mandatory username setup must run BEFORE the unauthenticated/direct-launch bypass check
    const idxMandatory = appSrc.indexOf('if (needsMandatoryUsernameSetup)');
    const idxBypass = appSrc.indexOf('!hasDirectLaunchBypass');
    expect(idxMandatory).toBeGreaterThan(-1);
    expect(idxBypass).toBeGreaterThan(idxMandatory);
    expect(appSrc).toContain('accountUsername={');
  });

  it('simplifies ModeSelector to mode titles without descriptive paragraphs or bullet lists', () => {
    const html = renderToStaticMarkup(
      React.createElement(ModeSelector, {
        stats: createEmptyStats(),
        versusSession: DEFAULT_VERSUS_SESSION,
        onSelectMode: () => {},
        onOpenOnlineRoom: () => {},
        onOpenAvatars: () => {},
        onBack: () => {},
        onOpenSettings: () => {},
        soundEnabled: true,
        onToggleSound: () => {},
      })
    );

    expect(html).toContain('TORRE CLÁSICA');
    expect(html).toContain('MODO INFINITO');
    expect(html).toContain('MODO VERSUS');
    expect(html).toContain('MODO SUPERVIVENCIA');
    expect(html).not.toContain('<ul');
    expect(html).not.toContain('La experiencia original de 10 pisos');
    expect(html).not.toContain('Elige entre la experiencia clásica');
    expect(html).not.toContain('Duelo por turnos en el mismo dispositivo');
    expect(html).not.toContain('SALAS ONLINE EN VIVO');
    expect(html).not.toContain('7 NIVELES');
    expect(html).not.toContain('ADAPTATIVO');
    expect(html).not.toContain('ROJO VS AZUL');
    expect(html).not.toContain('2–4 JUGADORES');
    expect(html).not.toContain('RÉCORD');
    expect(html).not.toContain('SIN MARCA AÚN');
    expect(html).not.toContain('2 EQUIPOS');
  });

  it('simplifies SettingsModal to only the 3 audio controls while preserving hidden DEFAULT_SETTINGS fields', () => {
    const html = renderToStaticMarkup(
      React.createElement(SettingsModal, {
        settings: DEFAULT_SETTINGS,
        onUpdateSettings: () => {},
        onClose: () => {},
      })
    );

    expect(html).toContain('Música 8-bit');
    expect(html).toContain('Volumen de música');
    expect(html).toContain('Efectos de sonido');

    expect(html).not.toContain('Al agotarse el tiempo');
    expect(html).not.toContain('Generación dinámica de preguntas con IA');
    expect(html).not.toContain('Umbral de exigencia del validador IA');
    expect(html).not.toContain('Borrar estadísticas guardadas');

    // Verify localStorage persistence keeps hidden fields intact when audio settings change
    const updated = {
      ...DEFAULT_SETTINGS,
      musicEnabled: false,
      musicVolume: 0.35,
      soundEnabled: false,
    };
    saveSettings(updated);
    const loaded = loadSettings();
    expect(loaded.musicEnabled).toBe(false);
    expect(loaded.musicVolume).toBe(0.35);
    expect(loaded.soundEnabled).toBe(false);
    expect(loaded.timeoutMode).toBe(DEFAULT_SETTINGS.timeoutMode);
    expect(loaded.useAiGeneration).toBe(DEFAULT_SETTINGS.useAiGeneration);
    expect(loaded.confidenceThreshold).toBe(DEFAULT_SETTINGS.confidenceThreshold);
  });

  it('shows read-only account username in OnlineRoomScreen when authenticated and editable input for guests', () => {
    const authHtml = renderToStaticMarkup(
      React.createElement(OnlineRoomScreen, {
        initialMode: 'versus',
        accountUsername: 'GojoSatoru',
        soundEnabled: true,
        onToggleSound: () => {},
        onOpenSettings: () => {},
        onExit: () => {},
      })
    );

    expect(authHtml).toContain('GojoSatoru');
    expect(authHtml).toContain('online-authenticated-username-join');
    expect(authHtml).toContain('online-authenticated-username-create');
    expect(authHtml).not.toContain('online-join-name-input');
    expect(authHtml).not.toContain('online-create-name-input');

    const guestHtml = renderToStaticMarkup(
      React.createElement(OnlineRoomScreen, {
        initialMode: 'versus',
        accountUsername: null,
        soundEnabled: true,
        onToggleSound: () => {},
        onOpenSettings: () => {},
        onExit: () => {},
      })
    );

    expect(guestHtml).toContain('online-join-name-input');
    expect(guestHtml).toContain('online-create-name-input');
    expect(guestHtml).not.toContain('online-authenticated-username-join');
  });
});
