import React, { useState } from 'react';
import {
  authenticateWithGoogle,
  loginAccount,
  registerAccount,
  updateAccountUsername,
  type AccountProfile,
  type AuthSessionState,
} from '../services/persistenceApi';
import { GoogleSignInButton } from './GoogleSignInButton';

interface AuthPanelProps {
  persistenceEnabled: boolean;
  googleAuthEnabled: boolean;
  googleClientId: string | null;
  onAuthenticated: (
    nextSession: AuthSessionState,
    player: AccountProfile,
    message: string
  ) => void;
  onContinueAsGuest?: () => void;
  guestButtonLabel?: string;
  variant?: 'welcome' | 'modal';
}

export const AuthPanel: React.FC<AuthPanelProps> = ({
  persistenceEnabled,
  googleAuthEnabled,
  googleClientId,
  onAuthenticated,
  onContinueAsGuest,
  guestButtonLabel = 'CONTINUAR COMO INVITADO',
  variant = 'modal',
}) => {
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!persistenceEnabled) return;
    setAuthBusy(true);
    setAuthError(null);

    const res =
      authMode === 'register'
        ? await registerAccount({
            username: username.trim(),
            displayName: displayName.trim() || undefined,
            email: email.trim() || undefined,
            password,
          })
        : await loginAccount({
            username: username.trim(),
            password,
          });
    setAuthBusy(false);

    if (!res.ok || !res.data?.player) {
      setAuthError(res.error ?? 'No se pudo completar la autenticación.');
      return;
    }

    setPassword('');
    const msg =
      authMode === 'register'
        ? `Cuenta @${res.data.player.username} creada y sesión iniciada.`
        : `Sesión iniciada como ${res.data.player.displayName}.`;

    onAuthenticated(
      {
        authenticated: true,
        mode: 'account',
        persistenceEnabled: true,
        googleAuthEnabled,
        googleClientId,
        player: res.data.player,
      },
      res.data.player,
      msg
    );
  };

  const handleGoogleCredential = async (credential: string) => {
    if (!persistenceEnabled || !googleAuthEnabled) return;
    setAuthBusy(true);
    setAuthError(null);
    const res = await authenticateWithGoogle(credential);
    setAuthBusy(false);

    if (!res.ok || !res.data?.player) {
      setAuthError(res.error ?? 'No se pudo completar el acceso con Google.');
      return;
    }

    const msg = res.data.isNewAccount
      ? `Cuenta @${res.data.player.username} creada con Google.`
      : `Sesión iniciada con Google como ${res.data.player.displayName}.`;

    onAuthenticated(
      {
        authenticated: true,
        mode: 'account',
        persistenceEnabled: true,
        googleAuthEnabled,
        googleClientId,
        player: res.data.player,
      },
      res.data.player,
      msg
    );
  };

  return (
    <div className="space-y-4">
      {authError && (
        <div
          role="alert"
          className="rpg-inset border border-[#E65A5A] p-3 font-pixel-body text-sm text-[#FFB4B4]"
        >
          {authError}
        </div>
      )}

      {/* Method 1: Google Identity Services */}
      <div className="rpg-inset space-y-2.5 p-4">
        <p className="font-pixel-title text-xs text-[#77D8D5]">
          ACCESO RÁPIDO CON GOOGLE
        </p>
        {persistenceEnabled && googleAuthEnabled ? (
          <GoogleSignInButton
            clientId={googleClientId}
            disabled={authBusy}
            onCredential={(cred) => void handleGoogleCredential(cred)}
            onUnavailable={(msg) => setAuthError(msg)}
          />
        ) : (
          <button
            type="button"
            disabled
            data-testid="google-signin-button"
            className="rpg-btn rpg-btn-slate min-h-[44px] w-full justify-center px-4 py-2 text-xs opacity-65 cursor-not-allowed"
          >
            CONTINUAR CON GOOGLE
          </button>
        )}
        {!googleAuthEnabled && (
          <p className="font-pixel-body text-xs text-[#9BB0D4]">
            Acceso con Google no disponible por ahora; puedes usar tu contraseña o jugar como invitado.
          </p>
        )}
      </div>

      {/* Method 2: Traditional Username/Email + Password (single active form) */}
      <form onSubmit={handleAuthSubmit} className="rpg-inset p-4">
        <fieldset
          disabled={authBusy || !persistenceEnabled}
          className="space-y-3 border-0 p-0 m-0 disabled:opacity-65"
        >
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="auth-mode-login-btn"
              aria-pressed={authMode === 'login'}
              onClick={() => {
                setAuthMode('login');
                setAuthError(null);
              }}
              className={`rpg-btn min-h-[44px] px-3.5 py-2 text-xs ${
                authMode === 'login' ? 'rpg-btn-gold' : 'rpg-btn-slate'
              }`}
            >
              INICIAR SESIÓN
            </button>
            <button
              type="button"
              data-testid="auth-mode-register-btn"
              aria-pressed={authMode === 'register'}
              onClick={() => {
                setAuthMode('register');
                setAuthError(null);
              }}
              className={`rpg-btn min-h-[44px] px-3.5 py-2 text-xs ${
                authMode === 'register' ? 'rpg-btn-gold' : 'rpg-btn-slate'
              }`}
            >
              CREAR CUENTA
            </button>
          </div>

          <div
            className={`grid grid-cols-1 gap-3 ${
              authMode === 'register' ? 'sm:grid-cols-2' : ''
            }`}
          >
            <label className="block">
              <span className="block font-pixel-body text-xs text-[#C4D0E5]">
                {authMode === 'login'
                  ? 'Usuario o correo'
                  : 'Usuario (3-24 caracteres)'}
              </span>
              <input
                type="text"
                required
                minLength={3}
                maxLength={authMode === 'login' ? 120 : 24}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={
                  authMode === 'login'
                    ? 'ej. shinobi_99 o correo@ejemplo.com'
                    : 'ej. shinobi_99'
                }
                className="rpg-input mt-1 w-full min-h-[44px] px-3 py-2 text-base disabled:opacity-60 disabled:cursor-not-allowed"
              />
            </label>

            {authMode === 'register' && (
              <label className="block">
                <span className="block font-pixel-body text-xs text-[#C4D0E5]">
                  Nombre visible (opcional)
                </span>
                <input
                  type="text"
                  maxLength={24}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="ej. Itachi"
                  className="rpg-input mt-1 w-full min-h-[44px] px-3 py-2 text-base disabled:opacity-60 disabled:cursor-not-allowed"
                />
              </label>
            )}
          </div>

          {authMode === 'register' && (
            <label className="block">
              <span className="block font-pixel-body text-xs text-[#C4D0E5]">
                Correo electrónico (opcional)
              </span>
              <input
                type="email"
                maxLength={120}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ej. jugador@ejemplo.com"
                className="rpg-input mt-1 w-full min-h-[44px] px-3 py-2 text-base disabled:opacity-60 disabled:cursor-not-allowed"
              />
            </label>
          )}

          <label className="block">
            <span className="block font-pixel-body text-xs text-[#C4D0E5]">
              Contraseña (mín. 8 caracteres)
            </span>
            <input
              type="password"
              required
              minLength={8}
              maxLength={128}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="rpg-input mt-1 w-full min-h-[44px] px-3 py-2 text-base disabled:opacity-60 disabled:cursor-not-allowed"
            />
          </label>

          <button
            type="submit"
            data-testid="auth-submit-btn"
            disabled={authBusy || !persistenceEnabled}
            className="rpg-btn rpg-btn-gold min-h-[44px] px-4 py-2 text-xs disabled:opacity-50"
          >
            {authBusy
              ? 'PROCESANDO...'
              : authMode === 'register'
                ? 'CREAR CUENTA'
                : 'ENTRAR'}
          </button>
        </fieldset>
      </form>

      {/* Method 3: Continue as Guest */}
      {onContinueAsGuest && (
        <div
          className={`rpg-inset flex flex-wrap items-center justify-between gap-3 p-4 ${
            variant === 'welcome' ? 'border-t-2 border-[#394D70]' : ''
          }`}
        >
          <p className="font-pixel-body text-xs sm:text-sm text-[#C4D0E5]">
            ¿Prefieres jugar sin cuenta? Tu progreso local sigue disponible en este navegador.
          </p>
          <button
            type="button"
            data-testid="continue-as-guest-btn"
            onClick={onContinueAsGuest}
            className="rpg-btn rpg-btn-slate min-h-[44px] px-3.5 py-2 text-xs shrink-0"
          >
            {guestButtonLabel}
          </button>
        </div>
      )}
    </div>
  );
};

interface UsernameSetupPanelProps {
  player: AccountProfile;
  onCompleted: (updatedPlayer: AccountProfile) => void;
}

const USERNAME_PATTERN = /^[a-zA-Z0-9_-]{3,24}$/;

export const UsernameSetupPanel: React.FC<UsernameSetupPanelProps> = ({
  player,
  onCompleted,
}) => {
  const [usernameInput, setUsernameInput] = useState(player.username ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = usernameInput.trim();
    if (!USERNAME_PATTERN.test(trimmed)) {
      setError(
        'El nombre debe tener entre 3 y 24 caracteres (solo letras, números, _ o -).'
      );
      return;
    }

    setBusy(true);
    setError(null);
    const res = await updateAccountUsername(trimmed);
    setBusy(false);

    if (!res.ok || !res.data?.player) {
      setError(
        res.error ?? 'No se pudo guardar tu nombre de usuario. Intenta con otro.'
      );
      return;
    }

    onCompleted(res.data.player);
  };

  return (
    <form
      onSubmit={handleSubmit}
      data-testid="username-setup-form"
      className="rpg-inset space-y-4 p-5"
    >
      <div>
        <p className="font-pixel-hud text-lg tracking-[0.14em] text-[#F0C66A] uppercase">
          IDENTIDAD PERMANENTE EN LA TORRE
        </p>
        <h2 className="mt-1 font-pixel-title text-base sm:text-lg text-[#FFFDF7] px-text-shadow">
          ELIGE TU NOMBRE DE USUARIO
        </h2>
        <p className="mt-2 font-pixel-body text-sm text-[#C4D0E5] leading-relaxed">
          Este nombre te identificará automáticamente en todas las salas online. Elegirlo ahora es obligatorio y no consume tu cambio gratuito posterior.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          data-testid="username-setup-error"
          className="rpg-inset border border-[#E65A5A] p-3 font-pixel-body text-sm text-[#FFB4B4]"
        >
          {error}
        </div>
      )}

      <label className="block">
        <span className="block font-pixel-body text-xs text-[#C4D0E5]">
          Nombre de usuario (3–24 caracteres: letras, números, _ o -)
        </span>
        <input
          type="text"
          data-testid="username-setup-input"
          required
          minLength={3}
          maxLength={24}
          value={usernameInput}
          onChange={(e) => setUsernameInput(e.target.value)}
          disabled={busy}
          placeholder="ej. Luffy_King99"
          className="rpg-input mt-1.5 w-full min-h-[48px] px-3.5 py-2 text-base font-bold"
        />
      </label>

      <button
        type="submit"
        data-testid="username-setup-submit"
        disabled={busy}
        className="rpg-btn rpg-btn-gold min-h-[48px] w-full justify-center px-4 py-2.5 font-pixel-title text-xs sm:text-sm tracking-wider disabled:opacity-55"
      >
        {busy ? 'GUARDANDO...' : 'CONFIRMAR NOMBRE DE USUARIO'}
      </button>
    </form>
  );
};
