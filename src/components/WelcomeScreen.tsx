import React from 'react';
import type {
  AccountProfile,
  AuthSessionState,
} from '../services/persistenceApi';
import { AnimeTowerEmblem } from './AnimeTowerEmblem';
import { AuthPanel, UsernameSetupPanel } from './AuthPanel';
import { PixelSceneBackdrop } from '../pixel/PixelSceneBackdrop';

interface WelcomeScreenProps {
  mode: 'loading' | 'auth' | 'username-setup';
  authSession: AuthSessionState;
  onAuthenticated: (nextSession: AuthSessionState) => void;
  onUsernameConfigured: (updatedPlayer: AccountProfile) => void;
  onContinueAsGuest: () => void;
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  mode,
  authSession,
  onAuthenticated,
  onUsernameConfigured,
  onContinueAsGuest,
}) => {
  const googleAuthEnabled = Boolean(
    authSession.googleAuthEnabled && authSession.googleClientId
  );

  return (
    <div
      data-testid={`welcome-screen-${mode}`}
      className="relative flex min-h-screen flex-col items-center justify-center overflow-x-hidden px-4 py-8 text-[#F2E8D5]"
    >
      <PixelSceneBackdrop variant="title" />

      <div className="relative z-10 w-full max-w-2xl">
        <div className="rpg-panel-gold p-5 sm:p-8 shadow-2xl">
          <div className="flex flex-col items-center text-center">
            <AnimeTowerEmblem compact />
            <p className="mt-3 font-pixel-hud text-lg tracking-[0.18em] text-[#77D8D5] uppercase">
              BIENVENIDO A LA TORRE
            </p>
            <h1 className="mt-1 font-pixel-title text-xl sm:text-2xl text-[#F0C66A] px-text-shadow-lg">
              ANIME TOWER
            </h1>
          </div>

          <div className="mt-6">
            {mode === 'loading' && (
              <div
                data-testid="auth-loading-state"
                className="rpg-inset flex flex-col items-center gap-3 p-6 text-center"
              >
                <p className="font-pixel-title text-xs sm:text-sm text-[#77D8D5] animate-pulse">
                  COMPROBANDO SESIÓN...
                </p>
                <p className="font-pixel-body text-sm text-[#C4D0E5]">
                  Verificando tu cuenta y preparando tu ascenso.
                </p>
              </div>
            )}

            {mode === 'username-setup' && authSession.player && (
              <UsernameSetupPanel
                player={authSession.player}
                onCompleted={onUsernameConfigured}
              />
            )}

            {mode === 'auth' && (
              <AuthPanel
                variant="welcome"
                persistenceEnabled={authSession.persistenceEnabled}
                googleAuthEnabled={googleAuthEnabled}
                googleClientId={authSession.googleClientId ?? null}
                guestButtonLabel="ENTRAR COMO INVITADO"
                onAuthenticated={(nextSession) => onAuthenticated(nextSession)}
                onContinueAsGuest={onContinueAsGuest}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
