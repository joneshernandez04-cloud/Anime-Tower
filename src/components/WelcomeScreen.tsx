import React from 'react';
import { motion } from 'motion/react';
import type {
  AccountProfile,
  AuthSessionState,
} from '../services/persistenceApi';
import { AnimeTowerEmblem } from './AnimeTowerEmblem';
import { AuthPanel, UsernameSetupPanel } from './AuthPanel';
import { PixelSceneBackdrop } from '../pixel/PixelSceneBackdrop';
import { ARCADE_EASE } from './ui/ScreenTransition';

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

      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22, ease: ARCADE_EASE }}
        className="relative z-10 w-full max-w-2xl"
      >
        <div className="rpg-panel-gold p-5 sm:p-8 shadow-2xl">
          <div className="flex flex-col items-center text-center">
            <AnimeTowerEmblem compact />
            <h1 className="sr-only">ANIME TOWER</h1>
          </div>

          <div className="mt-5">
            {mode === 'loading' && (
              <div
                data-testid="auth-loading-state"
                className="rpg-inset flex flex-col items-center gap-2 p-6 text-center"
              >
                <p className="font-pixel-title text-xs sm:text-sm text-[#77D8D5] animate-pulse">
                  COMPROBANDO SESIÓN...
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
                guestButtonLabel="Modo invitado"
                onAuthenticated={(nextSession) => onAuthenticated(nextSession)}
                onContinueAsGuest={onContinueAsGuest}
              />
            )}
          </div>
        </div>
      </motion.div>
    </div>
  );
};
