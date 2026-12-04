import React, { Component, type ErrorInfo, type ReactNode } from 'react';
import { AnimeTowerEmblem } from './AnimeTowerEmblem';

interface ScreenLoadingFallbackProps {
  label?: string;
}

/**
 * Full-screen 16-bit pixel-art Suspense fallback preserving ANIME TOWER's
 * nocturnal palette (#101426) and RPG framing with zero white flash.
 */
export const ScreenLoadingFallback: React.FC<ScreenLoadingFallbackProps> = ({
  label = 'CARGANDO TORRE...',
}) => {
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="screen-loading-fallback"
      className="app-screen-shell safe-top-bar safe-bottom-bar w-full bg-[#101426] text-[#F2E8D5] flex flex-col items-center justify-center px-5 py-10"
    >
      <div className="rpg-panel flex w-full max-w-sm flex-col items-center gap-4 px-6 py-7 text-center">
        <AnimeTowerEmblem compact />
        <div
          aria-hidden="true"
          className="mt-1 flex items-center justify-center gap-2"
        >
          <span className="h-3 w-3 border-2 border-[#080B16] bg-[#F0C66A] animate-pulse" />
          <span className="h-3 w-3 border-2 border-[#080B16] bg-[#77D8D5] animate-pulse [animation-delay:150ms]" />
          <span className="h-3 w-3 border-2 border-[#080B16] bg-[#B494EB] animate-pulse [animation-delay:300ms]" />
        </div>
        <p className="font-pixel-hud text-xl tracking-[0.16em] text-[#77D8D5] px-text-shadow uppercase">
          {label}
        </p>
      </div>
    </div>
  );
};

/**
 * Compact modal overlay fallback so lazy-loaded modals never clear or shift
 * the underlying screen while their chunk resolves.
 */
export const ModalLoadingFallback: React.FC = () => {
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="modal-loading-fallback"
      className="modal-viewport-overlay fixed inset-x-0 z-50 flex items-center justify-center bg-[#080B16]/82 p-4"
    >
      <div className="rpg-panel flex w-full max-w-xs flex-col items-center gap-3 px-6 py-6 text-center">
        <div
          aria-hidden="true"
          className="flex items-center justify-center gap-2"
        >
          <span className="h-2.5 w-2.5 border-2 border-[#080B16] bg-[#F0C66A] animate-pulse" />
          <span className="h-2.5 w-2.5 border-2 border-[#080B16] bg-[#77D8D5] animate-pulse [animation-delay:150ms]" />
          <span className="h-2.5 w-2.5 border-2 border-[#080B16] bg-[#B494EB] animate-pulse [animation-delay:300ms]" />
        </div>
        <p className="font-pixel-hud text-lg tracking-[0.14em] text-[#F0C66A] px-text-shadow uppercase">
          CARGANDO PANEL...
        </p>
      </div>
    </div>
  );
};

interface LazyRouteBoundaryProps {
  resetKey: string;
  onFallbackToMenu?: () => void;
  children: ReactNode;
}

interface LazyRouteBoundaryState {
  hasError: boolean;
}

/**
 * Resilient ErrorBoundary for lazy-loaded screen/modal chunks so transient
 * network errors or stale deploys show a pixel-art recovery option instead of
 * a blank screen.
 */
export class LazyRouteBoundary extends Component<
  LazyRouteBoundaryProps,
  LazyRouteBoundaryState
> {
  public state: LazyRouteBoundaryState = { hasError: false };

  public static getDerivedStateFromError(): LazyRouteBoundaryState {
    return { hasError: true };
  }

  public componentDidUpdate(prevProps: LazyRouteBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  public componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Error is intentionally handled via in-app recovery UI without leaking internals
  }

  private handleRetry = (): void => {
    this.setState({ hasError: false });
  };

  public render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        role="alert"
        data-testid="lazy-chunk-error"
        className="app-screen-shell safe-top-bar safe-bottom-bar w-full bg-[#101426] text-[#F2E8D5] flex flex-col items-center justify-center px-5 py-10"
      >
        <div className="rpg-panel flex w-full max-w-md flex-col items-center gap-4 px-6 py-7 text-center">
          <AnimeTowerEmblem compact />
          <h2 className="font-pixel-title text-sm sm:text-base text-[#F0C66A] px-text-shadow">
            ERROR AL CARGAR PANTALLA
          </h2>
          <p className="font-pixel-body text-sm sm:text-base text-[#D8CCB6]">
            No se pudo descargar este módulo. Comprueba tu conexión o vuelve a intentarlo.
          </p>
          <div className="mt-1 flex w-full flex-col gap-2.5 sm:flex-row">
            <button
              type="button"
              onClick={this.handleRetry}
              className="rpg-btn rpg-btn-gold min-h-[44px] flex-1 px-4 font-pixel-title text-xs"
            >
              REINTENTAR
            </button>
            {this.props.onFallbackToMenu && (
              <button
                type="button"
                onClick={() => {
                  this.setState({ hasError: false });
                  this.props.onFallbackToMenu?.();
                }}
                className="rpg-btn rpg-btn-slate min-h-[44px] flex-1 px-4 font-pixel-body text-sm font-bold"
              >
                VOLVER AL MENÚ
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
