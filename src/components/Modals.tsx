import React, { useEffect, useId, useRef, useState } from 'react';
import { inspectLocalStatsForMigration } from '../game/storage';
import type { GameSettings, PlayerStats } from '../game/types';
import { useDialogFocusTrap } from '../hooks/useDialogFocusTrap';
import { useMobileKeyboardViewport } from '../hooks/useMobileKeyboardViewport';
import { PixelIcon } from '../pixel/PixelIcons';
import { TopicPixelIcon } from '../pixel/TopicPixelIcons';
import {
  authenticateWithGoogle,
  fetchCloudMatchHistory,
  fetchCloudProfileStats,
  fetchCompetitiveRankings,
  linkGoogleAccount,
  loginAccount,
  logoutAccount,
  migrateLocalStatsToAccount,
  registerAccount,
  type AuthSessionState,
  type CloudMatchHistoryItem,
  type CloudPlayerStats,
  type CompetitiveRankingRow,
} from '../services/persistenceApi';
import { GoogleSignInButton } from './GoogleSignInButton';

interface ModalShellProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}

const ModalShell: React.FC<ModalShellProps> = ({
  title,
  subtitle,
  onClose,
  children,
}) => {
  useMobileKeyboardViewport();
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const subtitleId = useId();

  useDialogFocusTrap({
    isOpen: true,
    containerRef: dialogRef,
    onClose,
  });

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="modal-viewport-overlay fixed inset-x-0 z-50 flex items-start sm:items-center justify-center bg-[#080B16]/82 p-3 sm:p-4 overflow-y-auto"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitle ? subtitleId : undefined}
        className="rpg-panel my-auto w-full max-w-2xl p-4 sm:p-7"
      >
        <div className="flex items-start justify-between gap-4 border-b-2 border-[#394D70] pb-4">
          <div>
            <h2
              id={titleId}
              className="font-pixel-title text-base sm:text-xl leading-snug text-[#F0C66A] px-text-shadow"
            >
              {title.toUpperCase()}
            </h2>
            {subtitle && (
              <p
                id={subtitleId}
                className="mt-1.5 font-pixel-body text-sm text-[#D8CCB6]"
              >
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Cerrar ${title}`}
            className="rpg-btn rpg-btn-slate h-11 w-11 p-0 shrink-0"
          >
            <PixelIcon name="cross" size={16} />
          </button>
        </div>
        <div className="mt-5">{children}</div>
      </div>
    </div>
  );
};

/* ---------------- STATISTICS MODAL ---------------- */

interface StatsModalProps {
  stats: PlayerStats;
  authSession?: AuthSessionState;
  onAuthSessionChange?: (next: AuthSessionState) => void;
  onClose: () => void;
}

type StatsTab = 'summary' | 'account' | 'rankings';
const STATS_TABS: readonly StatsTab[] = ['summary', 'account', 'rankings'];

export const StatsModal: React.FC<StatsModalProps> = ({
  stats,
  authSession,
  onAuthSessionChange,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<StatsTab>('summary');
  const statsTabRefs = useRef<Record<StatsTab, HTMLButtonElement | null>>({
    summary: null,
    account: null,
    rankings: null,
  });
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [linkPassword, setLinkPassword] = useState('');
  const [showLinkPanel, setShowLinkPanel] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authMessage, setAuthMessage] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const [cloudStats, setCloudStats] = useState<CloudPlayerStats | null>(null);
  const [cloudHistory, setCloudHistory] = useState<CloudMatchHistoryItem[]>([]);
  const [migrationBusy, setMigrationBusy] = useState(false);

  const [rankingScope, setRankingScope] = useState<'global' | 'versus' | 'survival'>('global');
  const [rankings, setRankings] = useState<CompetitiveRankingRow[]>([]);
  const [rankingsLoading, setRankingsLoading] = useState(false);
  const [rankingsError, setRankingsError] = useState<string | null>(null);

  const topTopics = Object.values(stats.topicStats)
    .sort((a, b) => b.plays - a.plays || b.bestScore - a.bestScore)
    .slice(0, 5);

  const isAuthenticated = Boolean(authSession?.authenticated && authSession.player);
  const persistenceEnabled = authSession?.persistenceEnabled ?? false;
  const googleAuthEnabled = Boolean(
    authSession?.googleAuthEnabled && authSession?.googleClientId
  );
  const googleClientId = authSession?.googleClientId ?? null;

  const refreshCloudProfile = async () => {
    const [statsRes, historyRes] = await Promise.all([
      fetchCloudProfileStats(),
      fetchCloudMatchHistory({ limit: 8 }),
    ]);
    if (statsRes.ok && statsRes.data) {
      setCloudStats(statsRes.data.stats);
    }
    if (historyRes.ok && historyRes.data) {
      setCloudHistory(historyRes.data.items);
    }
  };

  useEffect(() => {
    if (activeTab === 'account' && isAuthenticated) {
      void refreshCloudProfile();
    }
  }, [activeTab, isAuthenticated]);

  useEffect(() => {
    if (activeTab !== 'rankings') return;
    if (!persistenceEnabled) {
      setRankingsLoading(false);
      setRankings([]);
      setRankingsError(null);
      return;
    }
    let cancelled = false;
    setRankingsLoading(true);
    setRankingsError(null);
    void fetchCompetitiveRankings(
      rankingScope === 'global'
        ? { scope: 'global', limit: 15 }
        : { scope: 'mode', mode: rankingScope, limit: 15 }
    ).then((res) => {
      if (cancelled) return;
      setRankingsLoading(false);
      if (res.ok && res.data) {
        setRankings(res.data.entries);
      } else {
        setRankings([]);
        setRankingsError(
          res.error ?? 'No se pudo cargar el ranking competitivo en este momento.'
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeTab, rankingScope, persistenceEnabled]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!persistenceEnabled) return;
    setAuthBusy(true);
    setAuthError(null);
    setAuthMessage(null);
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
    setAuthMessage(
      authMode === 'register'
        ? `Cuenta @${res.data.player.username} creada y sesión iniciada.`
        : `Sesión iniciada como ${res.data.player.displayName}.`
    );
    onAuthSessionChange?.({
      authenticated: true,
      mode: 'account',
      persistenceEnabled: true,
      googleAuthEnabled,
      googleClientId,
      player: res.data.player,
    });
    await refreshCloudProfile();
  };

  const handleGoogleCredential = async (credential: string) => {
    if (!persistenceEnabled || !googleAuthEnabled) return;
    setAuthBusy(true);
    setAuthError(null);
    setAuthMessage(null);
    const res = await authenticateWithGoogle(credential);
    setAuthBusy(false);

    if (!res.ok || !res.data?.player) {
      setAuthError(
        res.error ?? 'No se pudo completar el acceso con Google.'
      );
      return;
    }

    setAuthMessage(
      res.data.isNewAccount
        ? `Cuenta @${res.data.player.username} creada con Google.`
        : `Sesión iniciada con Google como ${res.data.player.displayName}.`
    );
    onAuthSessionChange?.({
      authenticated: true,
      mode: 'account',
      persistenceEnabled: true,
      googleAuthEnabled,
      googleClientId,
      player: res.data.player,
    });
    await refreshCloudProfile();
  };

  const handleLinkGoogleCredential = async (credential: string) => {
    if (!persistenceEnabled || !googleAuthEnabled || !authSession?.player) return;
    setAuthBusy(true);
    setAuthError(null);
    setAuthMessage(null);
    const res = await linkGoogleAccount({
      credential,
      currentPassword: authSession.player.hasPassword ? linkPassword : undefined,
    });
    setAuthBusy(false);

    if (!res.ok || !res.data?.player) {
      setAuthError(
        res.error ?? 'No se pudo vincular tu cuenta de Google.'
      );
      return;
    }

    setLinkPassword('');
    setShowLinkPanel(false);
    setAuthMessage(
      res.data.alreadyLinked
        ? 'Tu cuenta de Google ya estaba vinculada.'
        : 'Cuenta de Google vinculada correctamente.'
    );
    onAuthSessionChange?.({
      authenticated: true,
      mode: 'account',
      persistenceEnabled: true,
      googleAuthEnabled,
      googleClientId,
      player: res.data.player,
    });
  };

  const handleLogout = async () => {
    setAuthBusy(true);
    setAuthError(null);
    setAuthMessage(null);
    await logoutAccount();
    setAuthBusy(false);
    setCloudStats(null);
    setCloudHistory([]);
    setShowLinkPanel(false);
    setLinkPassword('');
    setAuthMessage('Sesión cerrada. Sigues jugando en modo invitado.');
    onAuthSessionChange?.({
      authenticated: false,
      mode: 'guest',
      persistenceEnabled,
      googleAuthEnabled,
      googleClientId,
      player: null,
    });
  };

  const handleMigrateLocal = async () => {
    if (!authSession?.player) return;
    setMigrationBusy(true);
    setAuthError(null);
    setAuthMessage(null);
    const res = await migrateLocalStatsToAccount(authSession.player.id);
    setMigrationBusy(false);
    if (!res.ok || !res.data) {
      setAuthError(res.error ?? 'No se pudo migrar el progreso local.');
      return;
    }
    setAuthMessage(
      res.data.duplicate
        ? 'Tu progreso local ya había sido sincronizado anteriormente (sin duplicados).'
        : `Progreso local migrado con éxito (${res.data.importedGames} partidas importadas).`
    );
    await refreshCloudProfile();
  };

  const localInspection = isAuthenticated
    ? inspectLocalStatsForMigration(authSession?.player?.id)
    : null;

  const handleStatsTabKeyDown = (e: React.KeyboardEvent, current: StatsTab) => {
    const idx = STATS_TABS.indexOf(current);
    let nextIdx = -1;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % STATS_TABS.length;
    else if (e.key === 'ArrowLeft')
      nextIdx = (idx - 1 + STATS_TABS.length) % STATS_TABS.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = STATS_TABS.length - 1;
    else return;

    e.preventDefault();
    const nextTab = STATS_TABS[nextIdx];
    setActiveTab(nextTab);
    statsTabRefs.current[nextTab]?.focus();
  };

  return (
    <ModalShell
      title="Estadísticas"
      subtitle={
        isAuthenticated && authSession?.player
          ? `Cuenta conectada: @${authSession.player.username} · Progreso sincronizado`
          : 'Historial guardado localmente en tu navegador · Sin registro requerido'
      }
      onClose={onClose}
    >
      <div
        role="tablist"
        aria-label="Secciones de estadísticas"
        className="mb-4 flex flex-wrap gap-2"
      >
        <button
          ref={(el) => {
            statsTabRefs.current.summary = el;
          }}
          type="button"
          role="tab"
          id="stats-tab-summary"
          aria-selected={activeTab === 'summary'}
          aria-controls="stats-panel-summary"
          tabIndex={activeTab === 'summary' ? 0 : -1}
          onClick={() => setActiveTab('summary')}
          onKeyDown={(e) => handleStatsTabKeyDown(e, 'summary')}
          className={`rpg-btn min-h-[44px] px-3.5 py-2 text-xs ${
            activeTab === 'summary' ? 'rpg-btn-gold' : 'rpg-btn-slate'
          }`}
        >
          RESUMEN
        </button>
        <button
          ref={(el) => {
            statsTabRefs.current.account = el;
          }}
          type="button"
          role="tab"
          id="stats-tab-account"
          aria-selected={activeTab === 'account'}
          aria-controls="stats-panel-account"
          tabIndex={activeTab === 'account' ? 0 : -1}
          onClick={() => setActiveTab('account')}
          onKeyDown={(e) => handleStatsTabKeyDown(e, 'account')}
          className={`rpg-btn min-h-[44px] px-3.5 py-2 text-xs ${
            activeTab === 'account' ? 'rpg-btn-gold' : 'rpg-btn-slate'
          }`}
        >
          {isAuthenticated ? 'CUENTA · ACTIVA' : 'CUENTA (OPCIONAL)'}
        </button>
        <button
          ref={(el) => {
            statsTabRefs.current.rankings = el;
          }}
          type="button"
          role="tab"
          id="stats-tab-rankings"
          aria-selected={activeTab === 'rankings'}
          aria-controls="stats-panel-rankings"
          tabIndex={activeTab === 'rankings' ? 0 : -1}
          onClick={() => setActiveTab('rankings')}
          onKeyDown={(e) => handleStatsTabKeyDown(e, 'rankings')}
          className={`rpg-btn min-h-[44px] px-3.5 py-2 text-xs ${
            activeTab === 'rankings' ? 'rpg-btn-gold' : 'rpg-btn-slate'
          }`}
        >
          RANKING ONLINE
        </button>
      </div>

      {activeTab === 'summary' && (
        <div
          role="tabpanel"
          id="stats-panel-summary"
          aria-labelledby="stats-tab-summary"
        >
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatTile label="Partidas jugadas" value={String(stats.gamesPlayed)} />
            <StatTile label="Cimas clásicas" value={String(stats.gamesCompleted)} />
            <StatTile label="Mejor puntuación" value={String(stats.bestScore)} />
            <StatTile label="Promedio" value={String(stats.averageScore)} />
            <StatTile label="Porcentaje éxito" value={`${stats.successRate}%`} />
            <StatTile label="Mejor racha" value={String(stats.bestStreak)} />
            <StatTile
              label="Récord clásico"
              value={`${stats.maxLevelRecord}/7`}
            />
            <StatTile
              label="Aciertos totales"
              value={String(stats.totalQuestionsCorrect)}
            />
          </div>

          {/* Dedicated Modo Infinito Stats Strip */}
          <div className="mt-5">
            <h3 className="flex items-center gap-2 font-pixel-title text-xs text-[#C9ADF0] px-text-shadow">
              <PixelIcon name="infinity" size={16} />
              MODO INFINITO
            </h3>
            <div className="mt-2.5 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <StatTile
                label="Partidas ∞"
                value={String(stats.infiniteGamesPlayed)}
              />
              <StatTile
                label="Piso récord"
                value={
                  stats.infiniteBestFloor > 0
                    ? `P${stats.infiniteBestFloor}`
                    : '—'
                }
              />
              <StatTile
                label="Mejor puntaje ∞"
                value={String(stats.infiniteBestScore)}
              />
              <StatTile
                label="Pisos superados"
                value={String(stats.infiniteTotalFloorsCleared)}
              />
            </div>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2">
            <div>
              <h3 className="font-pixel-title text-xs text-[#77D8D5] px-text-shadow">
                TEMÁTICAS MÁS JUGADAS
              </h3>
              {topTopics.length === 0 ? (
                <p className="mt-2.5 font-pixel-body text-sm text-[#C4D0E5]">
                  Completa tu primera partida para ver tus temáticas favoritas.
                </p>
              ) : (
                <ul className="mt-2.5 space-y-2">
                  {topTopics.map((item) => (
                    <li
                      key={item.topicId}
                      className="rpg-inset flex items-center justify-between gap-2 px-3 py-2 text-sm"
                    >
                      <span className="flex items-center gap-2 font-pixel-body font-bold text-[#F2E8D5] truncate">
                        <TopicPixelIcon topicId={item.topicId} size={18} />
                        <span className="truncate">{item.topicName}</span>
                      </span>
                      <span className="font-pixel-hud text-lg leading-none text-[#F0C66A] shrink-0">
                        {item.plays}× · {item.bestScore} PTS
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <h3 className="font-pixel-title text-xs text-[#77D8D5] px-text-shadow">
                ÚLTIMAS PARTIDAS
              </h3>
              {stats.recentMatches.length === 0 ? (
                <p className="mt-2.5 font-pixel-body text-sm text-[#C4D0E5]">
                  Aún no hay partidas registradas.
                </p>
              ) : (
                <ul className="mt-2.5 space-y-2">
                  {stats.recentMatches.slice(0, 5).map((match, idx) => (
                    <li
                      key={`${match.playedAt}-${idx}`}
                      className="rpg-inset flex items-center justify-between gap-2 px-3 py-2 text-sm"
                    >
                      <div className="min-w-0">
                        <span className="block truncate font-pixel-body font-bold text-[#FFFDF7]">
                          {match.topicName}
                        </span>
                        <span className="font-pixel-body text-xs sm:text-sm text-[#C4D0E5]">
                          {match.gameMode === 'infinite'
                            ? `Infinito · Piso ${match.maxLevelReached ?? match.correctCount}`
                            : `${match.rank} · ${match.correctCount}/7`}
                        </span>
                      </div>
                      <span className="font-pixel-hud text-xl leading-none text-[#77D8D5] shrink-0">
                        {match.score} PTS
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'account' && (
        <div
          role="tabpanel"
          id="stats-panel-account"
          aria-labelledby="stats-tab-account"
          className="space-y-4"
        >
          {!persistenceEnabled && !isAuthenticated && (
            <div
              data-testid="account-local-mode-notice"
              className="rpg-inset p-4 font-pixel-body text-sm text-[#D8CCB6]"
            >
              Las cuentas en la nube no están activas en este entorno local.
              Puedes jugar libremente en <strong className="text-[#F0C66A]">Modo Invitado</strong>;
              tus estadísticas y récords se guardan automáticamente en este dispositivo.
            </div>
          )}

          {authError && (
            <div
              role="alert"
              className="rpg-inset border border-[#E65A5A] p-3 font-pixel-body text-sm text-[#FFB4B4]"
            >
              {authError}
            </div>
          )}
          {authMessage && (
            <div
              role="status"
              aria-live="polite"
              className="rpg-panel-gold p-3 font-pixel-body text-sm text-[#FFFDF7]"
            >
              {authMessage}
            </div>
          )}

          {!isAuthenticated ? (
            <div className="space-y-4">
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

              {/* Method 2: Traditional Username/Email + Password */}
              <form onSubmit={handleAuthSubmit} className="rpg-inset p-4">
                <fieldset
                  disabled={authBusy || !persistenceEnabled}
                  className="space-y-3 border-0 p-0 m-0 disabled:opacity-65"
                >
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      aria-pressed={authMode === 'login'}
                      onClick={() => setAuthMode('login')}
                      className={`rpg-btn min-h-[44px] px-3.5 py-2 text-xs ${
                        authMode === 'login' ? 'rpg-btn-gold' : 'rpg-btn-slate'
                      }`}
                    >
                      INICIAR SESIÓN
                    </button>
                    <button
                      type="button"
                      aria-pressed={authMode === 'register'}
                      onClick={() => setAuthMode('register')}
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
              <div className="rpg-inset flex flex-wrap items-center justify-between gap-3 p-4">
                <p className="font-pixel-body text-xs sm:text-sm text-[#C4D0E5]">
                  ¿Prefieres jugar sin cuenta? Tu progreso local sigue disponible en este navegador.
                </p>
                <button
                  type="button"
                  data-testid="continue-as-guest-btn"
                  onClick={onClose}
                  className="rpg-btn rpg-btn-slate min-h-[44px] px-3.5 py-2 text-xs shrink-0"
                >
                  CONTINUAR COMO INVITADO
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rpg-inset flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <p className="font-pixel-body text-base font-bold text-[#F0C66A]">
                    {authSession?.player?.displayName}{' '}
                    <span className="text-xs text-[#C4D0E5]">
                      (@{authSession?.player?.username})
                    </span>
                  </p>
                  <p className="font-pixel-body text-xs text-[#C4D0E5]">
                    Sesión segura activa · Tus partidas online cuentan para el ranking verificado.
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    {authSession?.player?.email && (
                      <span className="font-pixel-body text-xs text-[#9BB0D4]">
                        {authSession.player.email}
                      </span>
                    )}
                    {authSession?.player?.hasGoogleLinked && (
                      <span
                        data-testid="google-linked-badge"
                        className="border border-[#3E8E7E] bg-[#102624] px-2 py-0.5 font-pixel-body text-[11px] font-bold text-[#9EF0D8]"
                      >
                        GOOGLE VINCULADO
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {!authSession?.player?.hasGoogleLinked && googleAuthEnabled && (
                    <button
                      type="button"
                      data-testid="open-link-google-btn"
                      onClick={() => setShowLinkPanel((v) => !v)}
                      className="rpg-btn rpg-btn-cyan min-h-[44px] px-3.5 py-2 text-xs"
                    >
                      VINCULAR GOOGLE
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleLogout}
                    disabled={authBusy}
                    className="rpg-btn rpg-btn-slate min-h-[44px] px-3.5 py-2 text-xs"
                  >
                    CERRAR SESIÓN
                  </button>
                </div>
              </div>

              {showLinkPanel && !authSession?.player?.hasGoogleLinked && googleAuthEnabled && (
                <div
                  data-testid="link-google-panel"
                  className="rpg-inset space-y-3 border border-[#4A80C4] p-4"
                >
                  <p className="font-pixel-title text-xs text-[#77D8D5]">
                    VINCULAR CUENTA DE GOOGLE
                  </p>
                  <p className="font-pixel-body text-xs sm:text-sm text-[#C4D0E5]">
                    Confirma tu contraseña actual y selecciona tu cuenta de Google para vincular ambos accesos de forma segura.
                  </p>
                  {authSession?.player?.hasPassword && (
                    <label className="block">
                      <span className="block font-pixel-body text-xs text-[#C4D0E5]">
                        Contraseña actual
                      </span>
                      <input
                        type="password"
                        maxLength={128}
                        value={linkPassword}
                        onChange={(e) => setLinkPassword(e.target.value)}
                        placeholder="Introduce tu contraseña actual"
                        className="rpg-input mt-1 w-full min-h-[44px] px-3 py-2 text-base"
                      />
                    </label>
                  )}
                  <GoogleSignInButton
                    clientId={googleClientId}
                    disabled={
                      authBusy ||
                      (Boolean(authSession?.player?.hasPassword) &&
                        linkPassword.length < 1)
                    }
                    onCredential={(cred) => void handleLinkGoogleCredential(cred)}
                    onUnavailable={(msg) => setAuthError(msg)}
                    testId="google-link-signin-button"
                  />
                </div>
              )}

              {localInspection && localInspection.hasMigratableData && (
                <div className="rpg-panel-gold flex flex-wrap items-center justify-between gap-3 p-3.5">
                  <p className="font-pixel-body text-xs sm:text-sm text-[#FFFDF7]">
                    Detectamos progreso local en este navegador ({localInspection.payload?.stats.gamesPlayed ?? 0} partidas).
                    Puedes importarlo una sola vez a tu cuenta (marcado como importación local).
                  </p>
                  <button
                    type="button"
                    onClick={handleMigrateLocal}
                    disabled={migrationBusy}
                    className="rpg-btn rpg-btn-gold min-h-[44px] px-3.5 py-2 text-xs shrink-0"
                  >
                    {migrationBusy ? 'MIGRANDO...' : 'IMPORTAR PROGRESO LOCAL'}
                  </button>
                </div>
              )}

              {cloudStats && (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <StatTile
                    label="Partidas nube"
                    value={String(cloudStats.gamesPlayed)}
                  />
                  <StatTile
                    label="Online verificadas"
                    value={String(cloudStats.verifiedMatchesPlayed)}
                  />
                  <StatTile
                    label="Victorias online"
                    value={String(cloudStats.verifiedWins)}
                  />
                  <StatTile
                    label="Récord verificado"
                    value={String(cloudStats.verifiedBestScore)}
                  />
                </div>
              )}

              <div>
                <h3 className="font-pixel-title text-xs text-[#77D8D5] px-text-shadow">
                  HISTORIAL SINCRONIZADO
                </h3>
                {cloudHistory.length === 0 ? (
                  <p className="mt-2 font-pixel-body text-sm text-[#C4D0E5]">
                    Aún no tienes partidas guardadas en la nube.
                  </p>
                ) : (
                  <ul className="mt-2 space-y-2">
                    {cloudHistory.map((item) => (
                      <li
                        key={item.matchId}
                        className="rpg-inset flex items-center justify-between gap-2 px-3 py-2 text-sm"
                      >
                        <div className="min-w-0">
                          <span className="block truncate font-pixel-body font-bold text-[#FFFDF7]">
                            {item.topicName} ({item.mode})
                          </span>
                          <span className="font-pixel-body text-xs text-[#C4D0E5]">
                            {item.verificationSource === 'server_verified'
                              ? 'Verificado por servidor'
                              : item.verificationSource === 'local_import'
                                ? 'Importado de localStorage'
                                : 'Partida individual'}
                          </span>
                        </div>
                        <span className="font-pixel-hud text-lg text-[#F0C66A] shrink-0">
                          {item.score} PTS
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'rankings' && (
        <div
          role="tabpanel"
          id="stats-panel-rankings"
          aria-labelledby="stats-tab-rankings"
          className="space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              {(['global', 'versus', 'survival'] as const).map((scopeOpt) => (
                <button
                  key={scopeOpt}
                  type="button"
                  aria-pressed={rankingScope === scopeOpt}
                  onClick={() => setRankingScope(scopeOpt)}
                  className={`rpg-btn min-h-[44px] px-3.5 py-2 text-xs ${
                    rankingScope === scopeOpt ? 'rpg-btn-gold' : 'rpg-btn-slate'
                  }`}
                >
                  {scopeOpt === 'global'
                    ? 'GLOBAL'
                    : scopeOpt === 'versus'
                      ? 'VERSUS ONLINE'
                      : 'SUPERVIVENCIA'}
                </button>
              ))}
            </div>
            <span className="font-pixel-body text-xs text-[#77D8D5]">
              Solo partidas verificadas por servidor
            </span>
          </div>

          {!persistenceEnabled ? (
            <div
              data-testid="rankings-local-mode-notice"
              className="rpg-inset p-4 font-pixel-body text-sm text-[#D8CCB6]"
            >
              El ranking online global no está disponible en modo invitado local.
              Tus estadísticas, rachas y récords personales se guardan automáticamente en este dispositivo.
            </div>
          ) : rankingsLoading ? (
            <p
              role="status"
              aria-live="polite"
              className="rpg-inset p-4 font-pixel-body text-sm text-[#C4D0E5]"
            >
              Cargando ranking verificado...
            </p>
          ) : rankingsError ? (
            <p
              role="alert"
              className="rpg-inset p-4 font-pixel-body text-sm text-[#D8CCB6]"
            >
              {rankingsError}
            </p>
          ) : rankings.length === 0 ? (
            <p className="rpg-inset p-4 font-pixel-body text-sm text-[#C4D0E5]">
              Todavía no hay jugadores clasificados con partidas online verificadas en esta categoría.
            </p>
          ) : (
            <ul className="space-y-2">
              {rankings.map((entry) => (
                <li
                  key={entry.playerId}
                  className="rpg-inset flex items-center justify-between gap-3 px-3 py-2.5 text-sm"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="font-pixel-hud text-xl text-[#F0C66A] w-7 shrink-0">
                      #{entry.rank}
                    </span>
                    <div className="min-w-0">
                      <span className="block truncate font-pixel-body font-bold text-[#FFFDF7]">
                        {entry.displayName}{' '}
                        <span className="text-xs text-[#A6B4CC]">@{entry.username}</span>
                      </span>
                      <span className="font-pixel-body text-xs text-[#C4D0E5]">
                        {entry.wins} victorias · {entry.matchesPlayed} partidas · {entry.accuracyPct}% acierto
                      </span>
                    </div>
                  </div>
                  <span className="font-pixel-hud text-xl text-[#77D8D5] shrink-0">
                    {entry.bestScore} PTS
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </ModalShell>
  );
};

const StatTile: React.FC<{ label: string; value: string }> = ({
  label,
  value,
}) => (
  <div className="rpg-inset p-3">
    <span className="block font-pixel-body text-xs sm:text-sm font-semibold text-[#C4D0E5]">
      {label}
    </span>
    <span className="mt-1 block font-pixel-hud text-2xl leading-none text-[#F0C66A]">
      {value}
    </span>
  </div>
);

/* ---------------- HOW TO PLAY MODAL ---------------- */

interface HowToPlayModalProps {
  onClose: () => void;
}

const STEPS = [
  {
    num: '01',
    title: 'Elige tu modalidad y temática',
    desc: 'Al pulsar JUGAR elige entre Torre Clásica (7 niveles), Modo Infinito, Modo Versus local, Modo Supervivencia (2–4 jugadores con vidas y ruleta) o crea una Sala Online con amigos.',
  },
  {
    num: '02',
    title: 'Asciende superando trampas',
    desc: 'En todos los modos los pisos 1–7 salen del banco curado (con trampa predictiva en el piso 7) y desde el piso 8 la IA forja preguntas adaptadas a tus respuestas previas.',
  },
  {
    num: '03',
    title: 'Responde con precisión',
    desc: 'Escribe una respuesta válida y confirma con Enter. El validador inteligente reconoce alias, apodos y variantes.',
  },
  {
    num: '04',
    title: 'No reutilices respuestas',
    desc: 'Toda entidad aceptada queda sellada para el resto de la partida. Si usaste «Naruto Uzumaki», ya no podrás usar «Naruto» en pisos superiores.',
  },
  {
    num: '05',
    title: 'Supera el reloj de 30 segundos',
    desc: 'Cuentas con 30 segundos por piso en todos los modos. Si fallas un intento puedes volver a probar mientras el reloj corre.',
  },
  {
    num: '06',
    title: 'Sobrevive a las trampas extremas',
    desc: 'A partir de la pregunta 7 solo hay preguntas específicas con 1 a 3 salidas libres, y desde el piso 11 se activan Trampas Extremas con un máximo de 2 respuestas posibles.',
  },
];

export const HowToPlayModal: React.FC<HowToPlayModalProps> = ({ onClose }) => {
  return (
    <ModalShell
      title="Cómo jugar"
      subtitle="Conocimiento de anime + memoria + estrategia"
      onClose={onClose}
    >
      <ol className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {STEPS.map((step) => (
          <li key={step.num} className="rpg-inset p-3.5">
            <span className="font-pixel-hud text-xl leading-none text-[#F0C66A]">
              PASO {step.num}
            </span>
            <h3 className="mt-1 font-pixel-body text-base font-bold text-[#FFFDF7]">
              {step.title}
            </h3>
            <p className="mt-1 font-pixel-body text-sm leading-relaxed text-[#C4D0E5]">
              {step.desc}
            </p>
          </li>
        ))}
      </ol>

      <div className="rpg-panel-gold mt-5 flex items-start gap-3 px-4 py-3 text-sm leading-relaxed text-[#F2E8D5]">
        <PixelIcon name="spark" size={18} />
        <p className="font-pixel-body">
          <strong className="text-[#F0C66A]">Consejo estratégico:</strong> En los
          primeros pisos no gastes automáticamente a los personajes más famosos
          (como Goku, Luffy o Naruto): en Modo Infinito la pagoda tomará justo las
          respuestas que gastaste para acorralarte en pisos superiores.
        </p>
      </div>
    </ModalShell>
  );
};

/* ---------------- SETTINGS MODAL ---------------- */

interface SettingsModalProps {
  settings: GameSettings;
  onUpdateSettings: (next: GameSettings) => void;
  onClearStats: () => void;
  onClose: () => void;
}

const PixelToggle: React.FC<{
  checked: boolean;
  onToggle: () => void;
  label: string;
}> = ({ checked, onToggle, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={onToggle}
    className={`rpg-btn min-h-[44px] min-w-[76px] px-3 py-2 font-pixel-body text-xs font-bold tracking-[0.12em] uppercase shrink-0 ${
      checked ? 'rpg-btn-cyan' : 'rpg-btn-slate text-[#C4D0E5]'
    }`}
  >
    {checked ? 'ON' : 'OFF'}
  </button>
);

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  onUpdateSettings,
  onClearStats,
  onClose,
}) => {
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetDone, setResetDone] = useState(false);

  return (
    <ModalShell
      title="Configuración"
      subtitle="Ajusta el sonido, las reglas de tiempo y los datos guardados"
      onClose={onClose}
    >
      <div className="space-y-4">
        {/* 8-bit Music Toggle + Volume Slider */}
        <div className="rpg-inset px-4 py-3.5 space-y-3.5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="font-pixel-body text-base font-bold text-[#FFFDF7]">
                Música 8-bit
              </p>
              <p className="mt-0.5 font-pixel-body text-sm leading-snug text-[#C4D0E5]">
                Melodía original chiptune de ANIME TOWER (The Tower Theme).
              </p>
            </div>
            <PixelToggle
              checked={settings.musicEnabled && !settings.masterMuted}
              label="Música 8-bit"
              onToggle={() => {
                const currentlyAudible =
                  settings.musicEnabled && !settings.masterMuted;
                onUpdateSettings({
                  ...settings,
                  musicEnabled: !currentlyAudible,
                  masterMuted: currentlyAudible ? settings.masterMuted : false,
                });
              }}
            />
          </div>

          <div className="border-t border-[#394D70]/70 pt-3">
            <div className="flex items-center justify-between">
              <label
                htmlFor="music-volume-slider"
                className="font-pixel-body text-sm sm:text-base font-bold text-[#F2E8D5]"
              >
                Volumen de música
              </label>
              <span className="font-pixel-hud text-2xl leading-none text-[#F0C66A]">
                {Math.round(settings.musicVolume * 100)}%
              </span>
            </div>
            <input
              id="music-volume-slider"
              type="range"
              min={0}
              max={100}
              step={5}
              value={Math.round(settings.musicVolume * 100)}
              onChange={(e) => {
                const nextVol = Number(e.target.value) / 100;
                onUpdateSettings({
                  ...settings,
                  musicVolume: nextVol,
                  musicEnabled: nextVol > 0 ? true : settings.musicEnabled,
                  masterMuted: nextVol > 0 ? false : settings.masterMuted,
                });
              }}
              className="rpg-range mt-2 h-8 w-full accent-[#F0C66A]"
            />
            {settings.masterMuted && (
              <p className="mt-1.5 font-pixel-body text-xs text-[#F0C66A]">
                Silencio rápido activo en la barra superior. Activa música o efectos para restaurar el audio.
              </p>
            )}
          </div>
        </div>

        {/* Sound Effects Toggle */}
        <div className="rpg-inset flex items-center justify-between gap-4 px-4 py-3.5">
          <div>
            <p className="font-pixel-body text-base font-bold text-[#FFFDF7]">
              Efectos de sonido
            </p>
            <p className="mt-0.5 font-pixel-body text-sm leading-snug text-[#C4D0E5]">
              Sonidos retro al acertar, fallar, ascender y cuenta regresiva.
            </p>
          </div>
          <PixelToggle
            checked={settings.soundEnabled && !settings.masterMuted}
            label="Efectos de sonido"
            onToggle={() => {
              const currentlyAudible =
                settings.soundEnabled && !settings.masterMuted;
              onUpdateSettings({
                ...settings,
                soundEnabled: !currentlyAudible,
                masterMuted: currentlyAudible ? settings.masterMuted : false,
              });
            }}
          />
        </div>

        {/* Timeout Mode */}
        <div className="rpg-inset px-4 py-3.5">
          <p className="font-pixel-body text-base font-bold text-[#FFFDF7]">
            Al agotarse el tiempo (0s)
          </p>
          <p className="mt-0.5 font-pixel-body text-sm leading-snug text-[#C4D0E5]">
            Elige si el fallo por tiempo termina la partida al estilo Kabloom o te permite continuar al siguiente piso.
          </p>
          <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <button
              type="button"
              aria-pressed={settings.timeoutMode === 'end-run'}
              onClick={() =>
                onUpdateSettings({ ...settings, timeoutMode: 'end-run' })
              }
              className={`rpg-btn min-h-[44px] px-3 py-2 font-pixel-body text-sm font-bold ${
                settings.timeoutMode === 'end-run'
                  ? 'rpg-btn-cyan'
                  : 'rpg-btn-slate text-[#C4D0E5]'
              }`}
            >
              Terminar partida (Clásico)
            </button>
            <button
              type="button"
              aria-pressed={settings.timeoutMode === 'continue'}
              onClick={() =>
                onUpdateSettings({ ...settings, timeoutMode: 'continue' })
              }
              className={`rpg-btn min-h-[44px] px-3 py-2 font-pixel-body text-sm font-bold ${
                settings.timeoutMode === 'continue'
                  ? 'rpg-btn-cyan'
                  : 'rpg-btn-slate text-[#C4D0E5]'
              }`}
            >
              Avanzar al siguiente nivel
            </button>
          </div>
        </div>

        {/* AI Question Generation Toggle */}
        <div className="rpg-inset flex items-center justify-between gap-4 px-4 py-3.5">
          <div>
            <p className="font-pixel-body text-base font-bold text-[#FFFDF7]">
              Generación dinámica de preguntas con IA
            </p>
            <p className="mt-0.5 font-pixel-body text-sm leading-snug text-[#C4D0E5]">
              Genera preguntas adaptativas con IA a partir del piso 8 según tus respuestas (los pisos 1–7 siempre usan el banco local).
            </p>
          </div>
          <PixelToggle
            checked={settings.useAiGeneration}
            label="Generación dinámica de preguntas con IA"
            onToggle={() =>
              onUpdateSettings({
                ...settings,
                useAiGeneration: !settings.useAiGeneration,
              })
            }
          />
        </div>

        {/* AI Confidence Threshold */}
        <div className="rpg-inset px-4 py-3.5">
          <div className="flex items-center justify-between">
            <label
              htmlFor="confidence-slider"
              className="font-pixel-body text-base font-bold text-[#FFFDF7]"
            >
              Umbral de exigencia del validador IA
            </label>
            <span className="font-pixel-hud text-2xl leading-none text-[#77D8D5]">
              {Math.round(settings.confidenceThreshold * 100)}%
            </span>
          </div>
          <input
            id="confidence-slider"
            type="range"
            min={60}
            max={90}
            step={2}
            value={Math.round(settings.confidenceThreshold * 100)}
            onChange={(e) =>
              onUpdateSettings({
                ...settings,
                confidenceThreshold: Number(e.target.value) / 100,
              })
            }
            className="rpg-range mt-2.5 h-8 w-full accent-[#F0C66A]"
          />
          <p className="mt-1 font-pixel-body text-sm leading-snug text-[#C4D0E5]">
            Un umbral más alto exige mayor certeza y activa doble comprobación en casos dudosos.
          </p>
        </div>

        {/* Reset Stats with Confirmation */}
        <div className="rpg-panel-coral px-4 py-3.5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-pixel-body text-base font-bold text-[#F2E8D5]">
                Borrar estadísticas guardadas
              </p>
              <p className="font-pixel-body text-xs sm:text-sm text-[#F2ACA6]">
                Elimina partidas jugadas, récords y el historial local de preguntas.
              </p>
            </div>

            {!confirmReset ? (
              <button
                type="button"
                onClick={() => {
                  setConfirmReset(true);
                  setResetDone(false);
                }}
                className="rpg-btn rpg-btn-danger min-h-[44px] px-4 py-2 font-pixel-body text-sm font-bold shrink-0"
              >
                <PixelIcon name="trash" size={16} />
                Borrar estadísticas
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    onClearStats();
                    setConfirmReset(false);
                    setResetDone(true);
                  }}
                  className="rpg-btn rpg-btn-danger min-h-[44px] px-3.5 py-2 font-pixel-body text-sm font-bold"
                >
                  Confirmar borrado
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="rpg-btn rpg-btn-slate min-h-[44px] px-3.5 py-2 font-pixel-body text-sm font-bold"
                >
                  Cancelar
                </button>
              </div>
            )}
          </div>
          {resetDone && (
            <p
              role="status"
              aria-live="polite"
              className="mt-2 font-pixel-body text-sm font-bold text-[#7FB5A4]"
            >
              Las estadísticas locales han sido restablecidas a cero.
            </p>
          )}
        </div>
      </div>
    </ModalShell>
  );
};
