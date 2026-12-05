import React, { useEffect, useRef, useState } from 'react';

interface GoogleCredentialResponse {
  credential?: string;
}

interface GoogleAccountsIdApi {
  initialize: (config: {
    client_id: string;
    callback: (response: GoogleCredentialResponse) => void;
    auto_select?: boolean;
    cancel_on_tap_outside?: boolean;
  }) => void;
  renderButton: (
    parent: HTMLElement,
    options: {
      theme?: 'outline' | 'filled_blue' | 'filled_black';
      size?: 'large' | 'medium' | 'small';
      text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
      shape?: 'rectangular' | 'pill' | 'circle' | 'square';
      locale?: string;
      width?: number;
    }
  ) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: GoogleAccountsIdApi;
      };
    };
  }
}

const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
let gisLoadPromise: Promise<void> | null = null;

function loadGoogleIdentityScript(): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('No browser window'));
  }
  if (window.google?.accounts?.id) {
    return Promise.resolve();
  }
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${GIS_SCRIPT_URL}"]`
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => {
          gisLoadPromise = null;
          reject(new Error('Failed to load Google Identity Services'));
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoadPromise = null;
      reject(new Error('Failed to load Google Identity Services'));
    };
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

export interface GoogleSignInButtonProps {
  clientId: string | null | undefined;
  disabled?: boolean;
  onCredential: (credential: string) => void;
  onUnavailable?: (message: string) => void;
  testId?: string;
}

export const GoogleSignInButton: React.FC<GoogleSignInButtonProps> = ({
  clientId,
  disabled = false,
  onCredential,
  onUnavailable,
  testId = 'google-signin-button',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const callbackRef = useRef(onCredential);
  callbackRef.current = onCredential;
  const onUnavailableRef = useRef(onUnavailable);
  onUnavailableRef.current = onUnavailable;

  const [scriptState, setScriptState] = useState<'idle' | 'ready' | 'error'>(
    clientId ? 'idle' : 'error'
  );

  useEffect(() => {
    if (!clientId) {
      setScriptState('error');
      return;
    }

    let cancelled = false;
    setScriptState('idle');

    void loadGoogleIdentityScript()
      .then(() => {
        if (cancelled) return;
        const gsi = window.google?.accounts?.id;
        const container = containerRef.current;
        if (!gsi || !container) {
          setScriptState('error');
          return;
        }

        container.innerHTML = '';
        gsi.initialize({
          client_id: clientId,
          callback: (resp) => {
            if (resp.credential) {
              callbackRef.current(resp.credential);
            }
          },
          auto_select: false,
          cancel_on_tap_outside: true,
        });
        gsi.renderButton(container, {
          theme: 'filled_black',
          size: 'large',
          text: 'continue_with',
          shape: 'rectangular',
          locale: 'es',
          width: 280,
        });
        setScriptState('ready');
      })
      .catch(() => {
        if (cancelled) return;
        setScriptState('error');
        onUnavailableRef.current?.(
          'No se pudo cargar el acceso con Google en este momento. Puedes usar tu contraseña o jugar como invitado.'
        );
      });

    return () => {
      cancelled = true;
    };
  }, [clientId]);

  if (!clientId) {
    return (
      <button
        type="button"
        disabled
        data-testid={testId}
        className="rpg-btn rpg-btn-slate min-h-[44px] w-full justify-center px-4 py-2 text-xs opacity-65 cursor-not-allowed"
      >
        CONTINUAR CON GOOGLE (NO CONFIGURADO)
      </button>
    );
  }

  return (
    <div
      data-testid={testId}
      aria-disabled={disabled ? 'true' : undefined}
      className={`relative flex min-h-[44px] w-full items-center justify-center ${
        disabled ? 'pointer-events-none opacity-55' : ''
      }`}
    >
      <div ref={containerRef} className="flex justify-center" />
      {scriptState === 'idle' && (
        <span className="font-pixel-body text-xs text-[#C4D0E5]">
          Cargando acceso con Google...
        </span>
      )}
      {scriptState === 'error' && (
        <span className="font-pixel-body text-xs text-[#F2ACA6]">
          Acceso con Google no disponible en este navegador.
        </span>
      )}
    </div>
  );
};
