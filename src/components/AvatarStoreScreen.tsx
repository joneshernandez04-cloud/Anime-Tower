import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { motion } from 'motion/react';
import {
  AVATAR_CATALOG,
  AVATAR_FRANCHISES,
  DEFAULT_AVATAR_ID,
  getAvatarById,
  getAvatarsByFranchise,
  type AvatarAnimationName,
  type AvatarDefinition,
  type AvatarFranchiseFilter,
} from '../game/avatarCatalog';
import {
  buildAvatarEconomyView,
  ECONOMY_CURRENCY_NAME,
  getDefaultUnlockedAvatarIds,
  GUEST_ECONOMY_LIMITATIONS_NOTICE,
  normalizeUnlockedAvatarIds,
  resolveSafeActiveAvatarId,
  type AvatarEconomyView,
  type EconomyTransactionKind,
} from '../game/economyRules';
import {
  isDocumentHidden,
  subscribePageVisibility,
} from '../hooks/pageVisibility';
import type {
  EconomySyncStatus,
  UnifiedAvatarPurchaseResult,
  UnifiedEconomyTransaction,
  UnifiedSetActiveAvatarResult,
} from '../hooks/usePlayerEconomy';
import { PixelIcon } from '../pixel/PixelIcons';
import { PixelSceneBackdrop } from '../pixel/PixelSceneBackdrop';
import { AnimeTowerEmblem } from './AnimeTowerEmblem';
import { AvatarPortrait } from './AvatarSprite';
import { TowerScene, type TowerSceneParticipant } from './tower/TowerScene';
import { PixelUiIcon } from './ui/PixelUiIcon';
import {
  ACTIVE_INDICATOR_SPRING,
  ARCADE_EASE,
  getStaggerItemDelay,
  MICRO_INTERACTION_TRANSITION,
} from './ui/ScreenTransition';

export type AvatarScreenTab = 'store' | 'inventory' | 'history';

interface ActionFeedbackState {
  tone: 'success' | 'error' | 'info';
  message: string;
}

const HISTORY_PAGE_SIZE = 20;

function formatTransactionKindLabel(kind: EconomyTransactionKind): string {
  switch (kind) {
    case 'match_reward':
      return 'RECOMPENSA DE PARTIDA';
    case 'avatar_purchase':
      return 'COMPRA DE AVATAR';
    case 'milestone_bonus':
      return 'BONO DE HITO';
    case 'admin_adjustment':
      return 'AJUSTE';
    default:
      return 'MOVIMIENTO';
  }
}

function formatTransactionTrustLabel(
  trustLevel: UnifiedEconomyTransaction['trustLevel']
): string {
  switch (trustLevel) {
    case 'guest_local':
      return 'LOCAL INVITADO';
    case 'unverified_client':
      return 'PARTIDA CLIENTE';
    case 'server_verified':
      return 'VERIFICADA';
    case 'system':
      return 'SISTEMA';
    default:
      return 'REGISTRO';
  }
}

function formatTransactionTimestamp(isoDate: string): string {
  const parsed = Date.parse(isoDate);
  if (!Number.isFinite(parsed)) return '';
  try {
    return new Date(parsed).toLocaleString('es-ES', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return isoDate.slice(0, 16).replace('T', ' ');
  }
}

type StoreTowerDemoPhase = 'idle' | 'climb' | 'victory' | 'defeat';

function getStoreDemoPhaseLabel(phase: StoreTowerDemoPhase): string {
  switch (phase) {
    case 'climb':
      return 'ESCALADA Y ATERRIZAJE';
    case 'victory':
      return 'VICTORIA';
    case 'defeat':
      return 'DERROTA';
    default:
      return 'REPOSO';
  }
}

const STORE_DEMO_CLIMB_MS = 1450;
const STORE_DEMO_VICTORY_MS = 1250;
const STORE_DEMO_DEFEAT_MS = 1100;
const STORE_DEMO_TOTAL_MS =
  STORE_DEMO_CLIMB_MS + STORE_DEMO_VICTORY_MS + STORE_DEMO_DEFEAT_MS;

export interface AvatarStoreScreenProps {
  activeAvatarId: string;
  onSelectAvatar: (
    avatarId: string
  ) => void | Promise<UnifiedSetActiveAvatarResult | void>;
  onBack: () => void;
  onQuickPlayClassic?: () => void;
  onOpenSettings: () => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
  economyMode?: 'guest' | 'account';
  economyPlayerId?: string | null;
  balance?: number | null;
  currencyName?: string;
  syncStatus?: EconomySyncStatus;
  syncError?: string | null;
  syncErrorCode?: string | null;
  economyNotice?: string | null;
  unlockedAvatarIds?: readonly string[];
  transactions?: readonly UnifiedEconomyTransaction[];
  initialTab?: AvatarScreenTab;
  onPurchaseAvatar?: (
    avatarId: string
  ) => Promise<UnifiedAvatarPurchaseResult>;
  onRefreshEconomy?: () => Promise<unknown>;
  onLoadTransactions?: (params?: { limit?: number; offset?: number }) => Promise<{
    ok: boolean;
    items: UnifiedEconomyTransaction[];
    total: number;
    error?: string;
    code?: string;
  }>;
}

export const AvatarStoreScreen: React.FC<AvatarStoreScreenProps> = ({
  activeAvatarId,
  onSelectAvatar,
  onBack,
  onQuickPlayClassic,
  onOpenSettings,
  soundEnabled,
  onToggleSound,
  economyMode = 'guest',
  economyPlayerId = null,
  balance = 0,
  currencyName = ECONOMY_CURRENCY_NAME,
  syncStatus = 'local',
  syncError = null,
  syncErrorCode = null,
  economyNotice = null,
  unlockedAvatarIds,
  transactions = [],
  initialTab = 'store',
  onPurchaseAvatar,
  onRefreshEconomy,
  onLoadTransactions,
}) => {
  const [activeTab, setActiveTab] = useState<AvatarScreenTab>(initialTab);
  const [franchiseFilter, setFranchiseFilter] =
    useState<AvatarFranchiseFilter>('all');
  const [inspectedAvatarId, setInspectedAvatarId] = useState<string>(
    activeAvatarId || DEFAULT_AVATAR_ID
  );
  const [isDemoPlaying, setIsDemoPlaying] = useState(false);
  const [demoPhase, setDemoPhase] = useState<StoreTowerDemoPhase>('idle');
  const [demoFloor, setDemoFloor] = useState<number>(1);
  const [demoAscendFrom, setDemoAscendFrom] = useState<number | null>(null);
  const [demoAscentKey, setDemoAscentKey] = useState<number>(0);
  const [manualAnimOverride, setManualAnimOverride] = useState<
    AvatarAnimationName | undefined
  >(undefined);
  const demoTimersRef = useRef<number[]>([]);

  // Economy action states with synchronous double-click lock
  const [pendingAction, setPendingAction] = useState<'idle' | 'purchase' | 'equip'>(
    'idle'
  );
  const [actionFeedback, setActionFeedback] =
    useState<ActionFeedbackState | null>(null);
  const actionLockRef = useRef(false);

  // Paginated transaction history state
  const [historyItems, setHistoryItems] = useState<UnifiedEconomyTransaction[]>(
    () => [...transactions]
  );
  const [historyTotal, setHistoryTotal] = useState<number>(transactions.length);
  const [historyLoadedFromApi, setHistoryLoadedFromApi] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const historyRequestSeqRef = useRef(0);

  const effectiveUnlockedIds = useMemo(
    () =>
      normalizeUnlockedAvatarIds(
        unlockedAvatarIds ?? getDefaultUnlockedAvatarIds()
      ),
    [unlockedAvatarIds]
  );

  const safeActiveAvatarId = useMemo(
    () => resolveSafeActiveAvatarId(activeAvatarId, effectiveUnlockedIds),
    [activeAvatarId, effectiveUnlockedIds]
  );

  const isEconomyLoading = syncStatus === 'loading';
  const isEconomyError = syncStatus === 'error';
  const isEconomyReady =
    !isEconomyLoading && !isEconomyError && typeof balance === 'number';
  const numericBalance = typeof balance === 'number' ? balance : 0;

  const catalogViewsById = useMemo(() => {
    const map = new Map<string, AvatarEconomyView>();
    for (const avatar of AVATAR_CATALOG) {
      map.set(
        avatar.id,
        buildAvatarEconomyView({
          avatar,
          balance: numericBalance,
          unlockedAvatarIds: effectiveUnlockedIds,
          activeAvatarId: safeActiveAvatarId,
        })
      );
    }
    return map;
  }, [numericBalance, effectiveUnlockedIds, safeActiveAvatarId]);

  const inspectedAvatar: AvatarDefinition = useMemo(
    () => getAvatarById(inspectedAvatarId),
    [inspectedAvatarId]
  );

  const inspectedView: AvatarEconomyView = useMemo(
    () =>
      catalogViewsById.get(inspectedAvatar.id) ??
      buildAvatarEconomyView({
        avatar: inspectedAvatar,
        balance: numericBalance,
        unlockedAvatarIds: effectiveUnlockedIds,
        activeAvatarId: safeActiveAvatarId,
      }),
    [
      catalogViewsById,
      inspectedAvatar,
      numericBalance,
      effectiveUnlockedIds,
      safeActiveAvatarId,
    ]
  );

  const unlockedCount = useMemo(() => {
    let count = 0;
    for (const avatar of AVATAR_CATALOG) {
      if (catalogViewsById.get(avatar.id)?.unlocked) {
        count += 1;
      }
    }
    return count;
  }, [catalogViewsById]);

  const visibleAvatars = useMemo(() => {
    const byFranchise = getAvatarsByFranchise(franchiseFilter);
    if (activeTab === 'inventory') {
      return byFranchise.filter(
        (avatar) => catalogViewsById.get(avatar.id)?.unlocked === true
      );
    }
    return byFranchise;
  }, [activeTab, franchiseFilter, catalogViewsById]);

  const activeAvatar = useMemo(
    () => getAvatarById(safeActiveAvatarId),
    [safeActiveAvatarId]
  );

  const isInspectedEquipped = inspectedView.equipped;
  const totalDemoDurationMs = STORE_DEMO_TOTAL_MS;

  const clearDemoTimers = useCallback(() => {
    for (const id of demoTimersRef.current) {
      window.clearTimeout(id);
    }
    demoTimersRef.current = [];
  }, []);

  const cancelDemoAndReset = useCallback(() => {
    clearDemoTimers();
    setIsDemoPlaying(false);
    setDemoPhase('idle');
    setDemoFloor(1);
    setDemoAscendFrom(null);
    setManualAnimOverride(undefined);
  }, [clearDemoTimers]);

  // Reset stage cleanly to Floor 1 idle whenever the inspected avatar changes
  useEffect(() => {
    cancelDemoAndReset();
  }, [inspectedAvatar.id, cancelDemoAndReset]);

  // Clean up timers on tab hide or unmount
  useEffect(() => {
    const unsubscribe = subscribePageVisibility((hidden) => {
      if (hidden) {
        cancelDemoAndReset();
      }
    });
    return () => {
      unsubscribe();
      clearDemoTimers();
    };
  }, [cancelDemoAndReset, clearDemoTimers]);

  const handlePreviewSingleState = useCallback(
    (target: StoreTowerDemoPhase) => {
      clearDemoTimers();
      setIsDemoPlaying(false);

      if (target === 'climb') {
        setDemoPhase('climb');
        setManualAnimOverride(undefined);
        setDemoFloor(2);
        setDemoAscendFrom(1);
        setDemoAscentKey((k) => k + 1);
        const doneId = window.setTimeout(() => {
          setDemoAscendFrom(null);
          setDemoPhase('idle');
        }, STORE_DEMO_CLIMB_MS);
        demoTimersRef.current = [doneId];
        return;
      }

      setDemoAscendFrom(null);
      setDemoFloor(target === 'idle' ? 1 : 2);
      setDemoPhase(target);
      setManualAnimOverride(target === 'idle' ? undefined : target);
    },
    [clearDemoTimers]
  );

  const handleStartDemo = useCallback(() => {
    if (isDemoPlaying || isDocumentHidden()) return;
    clearDemoTimers();
    setIsDemoPlaying(true);
    setManualAnimOverride(undefined);

    // 1. Climb P1 -> P2 + Land directly on Anime Tower
    setDemoPhase('climb');
    setDemoFloor(2);
    setDemoAscendFrom(1);
    setDemoAscentKey((k) => k + 1);

    // 2. Victory celebration on P2
    const tVictory = window.setTimeout(() => {
      setDemoAscendFrom(null);
      setDemoPhase('victory');
      setManualAnimOverride('victory');
    }, STORE_DEMO_CLIMB_MS);

    // 3. Defeat preview on P2
    const tDefeat = window.setTimeout(() => {
      setDemoPhase('defeat');
      setManualAnimOverride('defeat');
    }, STORE_DEMO_CLIMB_MS + STORE_DEMO_VICTORY_MS);

    // 4. Return to idle on P1
    const tReset = window.setTimeout(() => {
      setIsDemoPlaying(false);
      setDemoPhase('idle');
      setDemoFloor(1);
      setDemoAscendFrom(null);
      setManualAnimOverride(undefined);
    }, STORE_DEMO_TOTAL_MS);

    demoTimersRef.current = [tVictory, tDefeat, tReset];
  }, [clearDemoTimers, isDemoPlaying]);

  const demoParticipants = useMemo<readonly TowerSceneParticipant[]>(
    () => [
      {
        id: `store-demo-${inspectedAvatar.id}`,
        name: inspectedAvatar.name,
        avatarId: inspectedAvatar.id,
        floor: demoFloor,
        ascendingFromFloor: demoAscendFrom,
        ascentTriggerKey: demoAscentKey,
        animationOverride: manualAnimOverride,
        isLocal: true,
        accentHex: inspectedAvatar.accentHex,
      },
    ],
    [
      demoAscendFrom,
      demoAscentKey,
      demoFloor,
      inspectedAvatar.accentHex,
      inspectedAvatar.id,
      inspectedAvatar.name,
      manualAnimOverride,
    ]
  );

  const economySessionKey =
    economyMode === 'account'
      ? `account:${economyPlayerId ?? 'active'}`
      : 'guest';

  // Reset feedback and cancel any stale in-flight history requests when session/player switches
  useEffect(() => {
    setActionFeedback(null);
  }, [inspectedAvatar.id, economySessionKey]);

  useEffect(() => {
    historyRequestSeqRef.current += 1;
    setHistoryLoading(false);
    setHistoryLoadedFromApi(false);
    setHistoryError(null);
    setHistoryItems([]);
    setHistoryTotal(0);
  }, [economySessionKey]);

  // Keep fallback history synchronized with incoming snapshot transactions & reset on mode/account switch
  useEffect(() => {
    setHistoryItems([...transactions]);
    setHistoryTotal(transactions.length);
    setHistoryLoadedFromApi(false);
    setHistoryError(null);
  }, [economySessionKey, transactions]);

  const fetchHistoryPage = useCallback(
    async (offset: number, append: boolean) => {
      if (!onLoadTransactions) {
        setHistoryItems([...transactions]);
        setHistoryTotal(transactions.length);
        setHistoryError(null);
        return;
      }

      const seq = historyRequestSeqRef.current + 1;
      historyRequestSeqRef.current = seq;
      setHistoryLoading(true);
      setHistoryError(null);

      try {
        const res = await onLoadTransactions({
          limit: HISTORY_PAGE_SIZE,
          offset,
        });
        if (seq !== historyRequestSeqRef.current) return;

        if (!res.ok) {
          if (res.code === 'SESSION_CHANGED') {
            return;
          }
          setHistoryError(
            res.error ?? 'No se pudo cargar el historial de movimientos.'
          );
          if (!append) {
            setHistoryItems([]);
            setHistoryTotal(0);
          }
          return;
        }

        setHistoryLoadedFromApi(true);
        setHistoryTotal(res.total);
        setHistoryItems((prev) => {
          if (!append) return res.items;
          const seen = new Set(prev.map((item) => item.id));
          const merged = [...prev];
          for (const item of res.items) {
            if (!seen.has(item.id)) {
              merged.push(item);
            }
          }
          return merged;
        });
      } catch {
        if (seq !== historyRequestSeqRef.current) return;
        setHistoryError('No se pudo conectar para consultar el historial.');
      } finally {
        if (seq === historyRequestSeqRef.current) {
          setHistoryLoading(false);
        }
      }
    },
    [onLoadTransactions, transactions]
  );

  useEffect(() => {
    if (activeTab === 'history') {
      void fetchHistoryPage(0, false);
    }
  }, [activeTab, economySessionKey, syncStatus, fetchHistoryPage]);

  const handlePurchaseInspected = useCallback(async () => {
    if (actionLockRef.current || pendingAction !== 'idle') return;
    if (!isEconomyReady || !onPurchaseAvatar) return;

    if (inspectedView.unlocked) {
      setActionFeedback({
        tone: 'info',
        message: `${inspectedAvatar.name} ya está desbloqueado en tu inventario.`,
      });
      return;
    }

    if (!inspectedView.canPurchase) {
      setActionFeedback({
        tone: 'error',
        message: `Saldo insuficiente: necesitas ${inspectedView.missingFragments} ${currencyName} más para desbloquear a ${inspectedAvatar.name}.`,
      });
      return;
    }

    actionLockRef.current = true;
    setPendingAction('purchase');
    setActionFeedback(null);

    try {
      const result = await onPurchaseAvatar(inspectedAvatar.id);
      if (result.ok) {
        const paid = result.pricePaid ?? inspectedView.price;
        const after =
          typeof result.balanceAfter === 'number'
            ? result.balanceAfter
            : Math.max(0, numericBalance - paid);
        setActionFeedback({
          tone: 'success',
          message: `¡${inspectedAvatar.name} desbloqueado por ${paid} ${currencyName}! Saldo actual: ${after}.`,
        });
      } else if (result.duplicate || result.code === 'ALREADY_OWNED') {
        setActionFeedback({
          tone: 'info',
          message:
            result.error ??
            `${inspectedAvatar.name} ya está desbloqueado en tu inventario.`,
        });
        void onRefreshEconomy?.();
      } else if (result.code === 'INSUFFICIENT_FUNDS') {
        const missing =
          typeof result.missingFragments === 'number'
            ? result.missingFragments
            : inspectedView.missingFragments;
        setActionFeedback({
          tone: 'error',
          message:
            result.error ??
            `Saldo insuficiente: te faltan ${missing} ${currencyName}.`,
        });
      } else {
        setActionFeedback({
          tone: 'error',
          message:
            result.error ??
            'No se pudo completar la compra. No se ha descontado saldo.',
        });
      }
    } catch {
      setActionFeedback({
        tone: 'error',
        message:
          'Error de conexión al procesar la compra. No se ha aplicado ningún descuento.',
      });
    } finally {
      actionLockRef.current = false;
      setPendingAction('idle');
    }
  }, [
    currencyName,
    inspectedAvatar.id,
    inspectedAvatar.name,
    inspectedView.canPurchase,
    inspectedView.missingFragments,
    inspectedView.price,
    inspectedView.unlocked,
    isEconomyReady,
    numericBalance,
    onPurchaseAvatar,
    onRefreshEconomy,
    pendingAction,
  ]);

  const handleEquipInspected = useCallback(async (): Promise<boolean> => {
    if (actionLockRef.current || pendingAction !== 'idle') return false;
    if (!inspectedView.unlocked) {
      setActionFeedback({
        tone: 'error',
        message: `Debes desbloquear a ${inspectedAvatar.name} antes de poder equiparlo.`,
      });
      return false;
    }
    if (inspectedView.equipped) return true;
    if (isEconomyLoading || isEconomyError) {
      setActionFeedback({
        tone: 'error',
        message:
          'Espera a que finalice la sincronización de tu cuenta para cambiar de avatar.',
      });
      return false;
    }

    actionLockRef.current = true;
    setPendingAction('equip');
    setActionFeedback(null);

    try {
      const outcome = await onSelectAvatar(inspectedAvatar.id);
      if (outcome && typeof outcome === 'object' && 'ok' in outcome) {
        if (!outcome.ok) {
          setActionFeedback({
            tone: 'error',
            message:
              outcome.error ??
              `No se pudo equipar a ${inspectedAvatar.name}.`,
          });
          return false;
        }
      }
      setActionFeedback({
        tone: 'success',
        message: `${inspectedAvatar.name} equipado para Torre Clásica y Modo Infinito.`,
      });
      return true;
    } catch {
      setActionFeedback({
        tone: 'error',
        message: 'No se pudo guardar la selección de avatar.',
      });
      return false;
    } finally {
      actionLockRef.current = false;
      setPendingAction('idle');
    }
  }, [
    inspectedAvatar.id,
    inspectedAvatar.name,
    inspectedView.equipped,
    inspectedView.unlocked,
    isEconomyError,
    isEconomyLoading,
    onSelectAvatar,
    pendingAction,
  ]);

  const isVictoryBeat = demoPhase === 'victory';

  const displayedHistoryItems = historyLoadedFromApi
    ? historyItems
    : transactions;
  const displayedHistoryTotal = historyLoadedFromApi
    ? historyTotal
    : transactions.length;
  const hasMoreHistory =
    Boolean(onLoadTransactions) &&
    displayedHistoryItems.length < displayedHistoryTotal;

  const modeBadgeLabel =
    economyMode === 'guest'
      ? 'MODO INVITADO · LOCAL'
      : isEconomyLoading
        ? 'SINCRONIZANDO CUENTA...'
        : isEconomyError
          ? 'ERROR DE SINCRONIZACIÓN'
          : 'CUENTA SINCRONIZADA';

  const formattedBalanceLabel = isEconomyLoading
    ? 'CARGANDO...'
    : isEconomyError && balance === null
      ? 'NO DISPONIBLE'
      : `${numericBalance}`;

  const canAffordInspected = isEconomyReady && inspectedView.canPurchase;

  return (
    <div className="app-screen-shell relative w-full bg-[#101426] text-[#F2E8D5] flex flex-col">
      <PixelSceneBackdrop variant="select" dimLevel="medium" />

      {/* Top Retro HUD Bar */}
      <header className="safe-top-bar relative z-10 border-b-4 border-[#080B16] bg-[#151B32]/95 px-4 py-3 sm:px-8">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <motion.button
              type="button"
              data-testid="avatars-back-btn"
              onClick={onBack}
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.97 }}
              transition={MICRO_INTERACTION_TRANSITION}
              className="rpg-btn rpg-btn-slate min-h-[44px] px-3.5 py-2 font-pixel-body text-sm sm:text-base font-bold shrink-0"
            >
              <PixelUiIcon name="arrow-left" size={16} />
              Volver
            </motion.button>
            <div className="hidden sm:block">
              <AnimeTowerEmblem compact />
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5">
            <div className="hidden lg:flex items-center gap-2 border-2 border-[#394D70] bg-[#0F162A] px-3 py-1.5 font-pixel-hud text-lg tracking-wider text-[#F0C66A]">
              <PixelIcon name="star" size={15} />
              <span className="text-[#FFFDF7]">{activeAvatar.name.toUpperCase()}</span>
            </div>
            <motion.button
              type="button"
              onClick={onToggleSound}
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.96 }}
              transition={MICRO_INTERACTION_TRANSITION}
              aria-label={soundEnabled ? 'Silenciar sonido' : 'Activar sonido'}
              className="rpg-btn rpg-btn-slate h-11 w-11 p-0"
            >
              <PixelUiIcon name={soundEnabled ? 'volume-on' : 'volume-off'} size={20} />
            </motion.button>
            <motion.button
              type="button"
              onClick={onOpenSettings}
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.96 }}
              transition={MICRO_INTERACTION_TRANSITION}
              aria-label="Abrir configuración"
              className="rpg-btn rpg-btn-slate h-11 w-11 p-0"
            >
              <PixelUiIcon name="settings" size={20} />
            </motion.button>
          </div>
        </div>
      </header>

      {/* Main Avatar Collection Stage */}
      <main className="safe-bottom-bar relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 pt-6 pb-14 sm:px-8 sm:pt-8 sm:pb-14">
        {/* Heading + Wallet Strip + Tabs Row */}
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <h1 className="font-pixel-title text-xl sm:text-2xl lg:text-3xl leading-[1.35] text-[#F0C66A] px-text-shadow-lg">
              AVATARES DE LA TORRE
            </h1>
          </div>

          {/* Authoritative Wallet Summary Tile */}
          <div
            data-testid="store-wallet-summary"
            className={`flex flex-wrap items-center justify-between gap-4 px-4 py-3 sm:min-w-[290px] ${
              isEconomyError ? 'rpg-panel' : 'rpg-panel-gold'
            }`}
          >
            <div className="min-w-0">
              <p
                data-testid="store-economy-mode"
                className={`font-pixel-hud text-base tracking-[0.14em] uppercase ${
                  isEconomyError
                    ? 'text-[#F2ACA6]'
                    : economyMode === 'account'
                      ? 'text-[#77D8D5]'
                      : 'text-[#C4D0E5]'
                }`}
              >
                {modeBadgeLabel}
              </p>
              <div className="mt-0.5 flex items-baseline gap-2">
                <PixelIcon name="spark" size={16} />
                <span
                  data-testid="store-balance-value"
                  className={`font-pixel-hud text-3xl leading-none tabular-nums ${
                    isEconomyError && balance === null
                      ? 'text-[#F2ACA6]'
                      : 'text-[#F0C66A]'
                  }`}
                >
                  {formattedBalanceLabel}
                </span>
                {(!isEconomyLoading && !(isEconomyError && balance === null)) && (
                  <span className="font-pixel-hud text-base tracking-wider text-[#FFFDF7] uppercase">
                    {currencyName}
                  </span>
                )}
              </div>
            </div>

            <div className="border-l-2 border-[#2E4063] pl-3 text-right font-pixel-hud text-base tracking-wider tabular-nums text-[#C4D0E5]">
              <p className="text-[#FFFDF7]">
                {unlockedCount}/{AVATAR_CATALOG.length}
              </p>
              <p className="text-sm text-[#9EB2D4]">DESBLOQUEADOS</p>
            </div>
          </div>
        </div>

        {/* Honest Database / Sync Error Banner */}
        {isEconomyError && (
          <div
            role="alert"
            data-testid="store-sync-error"
            className="rpg-panel mt-4 flex flex-col gap-3 border-[#B45353] bg-[#241524]/95 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-start gap-3 min-w-0">
              <span className="mt-0.5 shrink-0 text-[#F2ACA6]">
                <PixelUiIcon name="alert" size={20} />
              </span>
              <div className="min-w-0">
                <p className="font-pixel-title text-xs text-[#F2ACA6]">
                  SINCRONIZACIÓN ECONÓMICA NO DISPONIBLE
                </p>
                <p className="mt-1 font-pixel-body text-sm text-[#F2E8D5]">
                  {syncError ??
                    'No se pudo conectar con PostgreSQL para consultar tu saldo y compras.'}
                  {syncErrorCode ? ` (${syncErrorCode})` : ''}
                </p>
              </div>
            </div>
            {onRefreshEconomy && (
              <button
                type="button"
                data-testid="store-retry-sync-btn"
                onClick={() => void onRefreshEconomy()}
                className="rpg-btn rpg-btn-slate min-h-[44px] shrink-0 px-4 py-2 font-pixel-title text-xs tracking-wider"
              >
                <PixelUiIcon name="reload" size={16} />
                Reintentar
              </button>
            )}
          </div>
        )}

        {/* Section Tabs Row */}
        <div
          role="tablist"
          aria-label="Secciones de avatares"
          className="mt-5 inline-flex flex-wrap items-center gap-2 self-start border-2 border-[#394D70] bg-[#151B32]/85 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'store'}
            data-testid="avatars-tab-store"
            onClick={() => setActiveTab('store')}
            className={`relative min-h-[40px] px-4 py-1.5 font-pixel-title text-xs tracking-wider cursor-pointer transition-colors ${
              activeTab === 'store'
                ? 'text-[#101426]'
                : 'text-[#C4D0E5] hover:text-[#FFFDF7]'
            }`}
          >
            {activeTab === 'store' && (
              <motion.span
                layoutId="avatar-store-active-tab"
                transition={ACTIVE_INDICATOR_SPRING}
                aria-hidden="true"
                className="absolute inset-0 bg-[#F0C66A] border-2 border-[#FFFDF7]"
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-2">
              <PixelIcon
                name="spark"
                size={14}
                tone={activeTab === 'store' ? 'dark' : 'default'}
              />
              TIENDA ({AVATAR_CATALOG.length})
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'inventory'}
            data-testid="avatars-tab-inventory"
            onClick={() => setActiveTab('inventory')}
            className={`relative min-h-[40px] px-4 py-1.5 font-pixel-title text-xs tracking-wider cursor-pointer transition-colors ${
              activeTab === 'inventory'
                ? 'text-[#101426]'
                : 'text-[#C4D0E5] hover:text-[#FFFDF7]'
            }`}
          >
            {activeTab === 'inventory' && (
              <motion.span
                layoutId="avatar-store-active-tab"
                transition={ACTIVE_INDICATOR_SPRING}
                aria-hidden="true"
                className="absolute inset-0 bg-[#77D8D5] border-2 border-[#FFFDF7]"
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-2">
              <PixelIcon
                name="shield"
                size={14}
                tone={activeTab === 'inventory' ? 'dark' : 'default'}
              />
              INVENTARIO ({unlockedCount})
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'history'}
            data-testid="avatars-tab-history"
            onClick={() => setActiveTab('history')}
            className={`relative min-h-[40px] px-4 py-1.5 font-pixel-title text-xs tracking-wider cursor-pointer transition-colors ${
              activeTab === 'history'
                ? 'text-[#101426]'
                : 'text-[#C4D0E5] hover:text-[#FFFDF7]'
            }`}
          >
            {activeTab === 'history' && (
              <motion.span
                layoutId="avatar-store-active-tab"
                transition={ACTIVE_INDICATOR_SPRING}
                aria-hidden="true"
                className="absolute inset-0 bg-[#6EE7B7] border-2 border-[#FFFDF7]"
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-2">
              <PixelUiIcon name="clock" size={16} />
              HISTORIAL
            </span>
          </button>
        </div>

        {/* Franchise Filter Strip (Store & Inventory) */}
        {activeTab !== 'history' && (
          <nav
            aria-label="Filtrar avatares por franquicia"
            className="mt-4 flex flex-wrap items-center gap-2 border-y-2 border-[#273454] py-3"
          >
            <button
              type="button"
              aria-pressed={franchiseFilter === 'all'}
              onClick={() => setFranchiseFilter('all')}
              className={`relative min-h-[40px] border-2 px-3.5 py-1.5 font-pixel-hud text-lg tracking-wider cursor-pointer transition-colors ${
                franchiseFilter === 'all'
                  ? 'border-[#77D8D5] text-[#FFFDF7]'
                  : 'border-[#394D70] bg-[#151B32] text-[#C4D0E5] hover:text-[#FFFDF7]'
              }`}
            >
              {franchiseFilter === 'all' && (
                <motion.span
                  layoutId="avatar-store-franchise-filter"
                  transition={ACTIVE_INDICATOR_SPRING}
                  aria-hidden="true"
                  className="absolute inset-0 bg-[#2C4F8D]"
                />
              )}
              <span className="relative z-10">
                TODAS (
                {activeTab === 'inventory' ? unlockedCount : AVATAR_CATALOG.length})
              </span>
            </button>
            {AVATAR_FRANCHISES.map((franchise) => {
              const count = AVATAR_CATALOG.filter((a) => {
                if (a.franchiseId !== franchise.id) return false;
                if (activeTab === 'inventory') {
                  return catalogViewsById.get(a.id)?.unlocked === true;
                }
                return true;
              }).length;
              const isSelected = franchiseFilter === franchise.id;
              return (
                <button
                  key={franchise.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setFranchiseFilter(franchise.id)}
                  className={`relative min-h-[40px] border-2 px-3.5 py-1.5 font-pixel-hud text-lg tracking-wider cursor-pointer transition-colors ${
                    isSelected
                      ? 'border-[#F0C66A] text-[#101426]'
                      : 'border-[#394D70] bg-[#151B32] text-[#C4D0E5] hover:text-[#FFFDF7]'
                  }`}
                >
                  {isSelected && (
                    <motion.span
                      layoutId="avatar-store-franchise-filter"
                      transition={ACTIVE_INDICATOR_SPRING}
                      aria-hidden="true"
                      className="absolute inset-0 bg-[#F0C66A]"
                    />
                  )}
                  <span className="relative z-10">
                    {franchise.label.toUpperCase()} ({count})
                  </span>
                </button>
              );
            })}
          </nav>
        )}

        {/* Main 2-Column Content: Catalog / History + Live Interactive Demo Stage */}
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_410px] lg:items-start">
          {/* Left Column: Store Cards, Inventory Cards, or Transaction History */}
          {activeTab === 'history' ? (
            <section
              aria-label="Historial de movimientos de Fragmentos de Torre"
              data-testid="avatar-history-panel"
              className="space-y-4"
            >
              <div className="rpg-panel-dark p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#273454] pb-3">
                  <div>
                    <h2 className="font-pixel-title text-xs sm:text-sm text-[#F0C66A] px-text-shadow">
                      HISTORIAL DE {currencyName.toUpperCase()}
                    </h2>
                    <p className="mt-1 font-pixel-body text-xs sm:text-sm text-[#C4D0E5]">
                      {economyMode === 'guest'
                        ? 'Movimientos guardados localmente en este navegador (últimos 50).'
                        : 'Registro de recompensas y compras sincronizado con tu cuenta PostgreSQL.'}
                    </p>
                  </div>
                  {onLoadTransactions && (
                    <button
                      type="button"
                      data-testid="history-refresh-btn"
                      disabled={historyLoading}
                      onClick={() => void fetchHistoryPage(0, false)}
                      className="rpg-btn rpg-btn-slate min-h-[44px] px-3.5 py-1.5 font-pixel-hud text-base tracking-wider"
                    >
                      <PixelIcon name="restart" size={14} />
                      {historyLoading ? 'CARGANDO...' : 'ACTUALIZAR'}
                    </button>
                  )}
                </div>

                {historyError && (
                  <div
                    role="alert"
                    data-testid="history-error-banner"
                    className="mt-4 border-2 border-[#B45353] bg-[#241524] p-3.5 font-pixel-body text-sm text-[#F2E8D5]"
                  >
                    <p className="font-bold text-[#F2ACA6]">
                      No se pudo cargar el historial
                    </p>
                    <p className="mt-1">{historyError}</p>
                  </div>
                )}

                {historyLoading && displayedHistoryItems.length === 0 ? (
                  <div
                    data-testid="history-loading-state"
                    className="py-8 text-center font-pixel-hud text-lg tracking-wider text-[#77D8D5]"
                  >
                    CARGANDO MOVIMIENTOS...
                  </div>
                ) : displayedHistoryItems.length > 0 ? (
                  <ul
                    data-testid="history-list"
                    className="mt-3 divide-y-2 divide-[#202B49]"
                  >
                    {displayedHistoryItems.map((tx) => {
                      const isCredit = tx.delta > 0;
                      const formattedTime = formatTransactionTimestamp(
                        tx.createdAt
                      );
                      return (
                        <li
                          key={tx.id}
                          data-testid={`history-row-${tx.kind}`}
                          className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-start sm:justify-between"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2 font-pixel-hud text-base tracking-wider">
                              <span
                                className={
                                  isCredit
                                    ? 'text-[#7FB5A4]'
                                    : 'text-[#F2ACA6]'
                                }
                              >
                                {formatTransactionKindLabel(tx.kind)}
                              </span>
                              <span aria-hidden="true" className="text-[#56698D]">
                                ·
                              </span>
                              <span className="text-[#9EB2D4]">
                                {formatTransactionTrustLabel(tx.trustLevel)}
                              </span>
                              {formattedTime && (
                                <>
                                  <span
                                    aria-hidden="true"
                                    className="text-[#56698D]"
                                  >
                                    ·
                                  </span>
                                  <span className="text-[#9EB2D4] tabular-nums">
                                    {formattedTime}
                                  </span>
                                </>
                              )}
                            </div>
                            <p className="mt-1 font-pixel-body text-sm text-[#FFFDF7]">
                              {tx.description}
                            </p>
                            {tx.breakdown && tx.breakdown.length > 0 && (
                              <p className="mt-1 font-pixel-body text-xs text-[#C4D0E5]">
                                {tx.breakdown
                                  .map((line) => `${line.label} (+${line.amount})`)
                                  .join(' · ')}
                              </p>
                            )}
                          </div>

                          <div className="flex items-baseline justify-between gap-3 sm:flex-col sm:items-end shrink-0 tabular-nums">
                            <span
                              className={`font-pixel-hud text-2xl leading-none ${
                                isCredit ? 'text-[#7FB5A4]' : 'text-[#F2ACA6]'
                              }`}
                            >
                              {isCredit ? `+${tx.delta}` : tx.delta}
                            </span>
                            <span className="font-pixel-hud text-sm tracking-wider text-[#C4D0E5]">
                              SALDO: {tx.balanceAfter}
                            </span>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  !historyError && (
                    <div
                      data-testid="history-empty-state"
                      className="py-8 text-center"
                    >
                      <p className="font-pixel-title text-xs text-[#F0C66A]">
                        SIN MOVIMIENTOS TODAVÍA
                      </p>
                      <p className="mt-2 font-pixel-body text-sm text-[#C4D0E5]">
                        Completa partidas en Torre Clásica o Modo Infinito con al menos una respuesta correcta para ganar tus primeros {currencyName}.
                      </p>
                    </div>
                  )
                )}

                {hasMoreHistory && (
                  <div className="mt-4 flex justify-center border-t-2 border-[#202B49] pt-4">
                    <button
                      type="button"
                      data-testid="history-load-more-btn"
                      disabled={historyLoading}
                      onClick={() =>
                        void fetchHistoryPage(displayedHistoryItems.length, true)
                      }
                      className="rpg-btn rpg-btn-slate min-h-[44px] px-5 py-2 font-pixel-title text-xs tracking-wider"
                    >
                      {historyLoading
                        ? 'CARGANDO...'
                        : `CARGAR MÁS (${displayedHistoryItems.length}/${displayedHistoryTotal})`}
                    </button>
                  </div>
                )}
              </div>

              {/* Guest / Account Separation Notice */}
              <div
                data-testid={
                  economyMode === 'guest'
                    ? 'store-guest-notice'
                    : 'store-account-notice'
                }
                className="rpg-panel-slate border-2 border-[#2A3856] bg-[#131A30]/90 p-4"
              >
                <p className="font-pixel-hud text-lg tracking-[0.12em] text-[#F0C66A] uppercase">
                  {economyMode === 'guest'
                    ? 'ECONOMÍA LOCAL DE INVITADO'
                    : 'ECONOMÍA DE CUENTA REGISTRADA'}
                </p>
                <p className="mt-1.5 font-pixel-body text-xs sm:text-sm leading-relaxed text-[#C4D0E5]">
                  {economyMode === 'guest'
                    ? economyNotice ?? GUEST_ECONOMY_LIMITATIONS_NOTICE
                    : 'Tu saldo, compras y avatares están guardados en tu cuenta y separados de los datos locales del modo invitado. Las recompensas de partidas individuales son cosméticas.'}
                </p>
              </div>
            </section>
          ) : (
            <section
              aria-label={
                activeTab === 'store'
                  ? 'Catálogo de la tienda de avatares'
                  : 'Inventario personal de avatares'
              }
              className="space-y-4"
            >
              {visibleAvatars.length > 0 ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {visibleAvatars.map((avatar, index) => {
                    const view =
                      catalogViewsById.get(avatar.id) ??
                      buildAvatarEconomyView({
                        avatar,
                        balance: numericBalance,
                        unlockedAvatarIds: effectiveUnlockedIds,
                        activeAvatarId: safeActiveAvatarId,
                      });
                    const isSelectedForInspection =
                      inspectedAvatar.id === avatar.id;
                    const isEquipped = view.equipped;
                    const canBuyCard = isEconomyReady && view.canPurchase;

                    let cardStatusLabel = 'BLOQUEADO';
                    let cardStatusColor = 'text-[#C4D0E5]';
                    if (isEquipped) {
                      cardStatusLabel = 'EQUIPADO';
                      cardStatusColor = 'text-[#77D8D5]';
                    } else if (view.unlocked) {
                      cardStatusLabel = 'DESBLOQUEADO';
                      cardStatusColor = 'text-[#7FB5A4]';
                    } else if (canBuyCard) {
                      cardStatusLabel = 'DISPONIBLE';
                      cardStatusColor = 'text-[#F0C66A]';
                    } else if (isEconomyReady && view.missingFragments > 0) {
                      cardStatusLabel = `BLOQUEADO · FALTAN ${view.missingFragments}`;
                      cardStatusColor = 'text-[#F2ACA6]';
                    }

                    return (
                      <motion.button
                        key={avatar.id}
                        type="button"
                        data-testid={`avatar-card-${avatar.id}`}
                        data-avatar-status={view.status}
                        aria-pressed={isSelectedForInspection}
                        onClick={() => setInspectedAvatarId(avatar.id)}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{
                          duration: 0.18,
                          delay: getStaggerItemDelay(index),
                          ease: ARCADE_EASE,
                        }}
                        whileHover={{ y: -2 }}
                        whileTap={{ scale: 0.985 }}
                        className={`group flex flex-col justify-between p-4 sm:p-5 text-left transition-colors cursor-pointer ${
                          isSelectedForInspection
                            ? 'rpg-panel-gold'
                            : isEquipped
                              ? 'rpg-panel-cyan'
                              : 'rpg-panel hover:bg-[#232F4D]'
                        }`}
                      >
                        <div className="flex items-center gap-4">
                          <div className="rpg-inset relative flex h-20 w-20 shrink-0 items-center justify-center bg-[#0C1224]">
                            <AvatarPortrait
                              avatarId={avatar.id}
                              size={64}
                              alt={`Retrato de ${avatar.name}`}
                            />
                            {!view.unlocked && (
                              <span
                                aria-hidden="true"
                                className="absolute right-1 bottom-1 flex h-6 w-6 items-center justify-center border border-[#3B4C70] bg-[#0B1020]/95 text-[#C4D0E5]"
                              >
                                <PixelUiIcon name="lock" size={16} />
                              </span>
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <span className="inline-block border border-[#394D70] bg-[#101426]/80 px-1.5 py-0.5 font-pixel-hud text-xs tracking-wider text-[#77D8D5] uppercase">
                              {avatar.franchiseLabel}
                            </span>
                            <h2 className="mt-1 font-pixel-title text-sm sm:text-base leading-snug text-[#FFFDF7] group-hover:text-[#F0C66A] px-text-shadow truncate">
                              {avatar.name}
                            </h2>
                          </div>
                        </div>

                        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t-2 border-[#2D3C5C] pt-3">
                          <span className="inline-flex items-center gap-1.5 font-pixel-hud text-lg tracking-wider tabular-nums text-[#F0C66A]">
                            {view.price === 0 ? (
                              'GRATIS'
                            ) : (
                              <>
                                <PixelIcon name="star" size={14} />
                                {view.price} FRAGMENTOS
                              </>
                            )}
                          </span>
                          <span
                            data-testid={`avatar-card-status-${avatar.id}`}
                            className={`font-pixel-title text-[10px] tracking-wider uppercase tabular-nums ${cardStatusColor}`}
                          >
                            {cardStatusLabel}
                          </span>
                        </div>
                      </motion.button>
                    );
                  })}
                </div>
              ) : (
                <div className="rpg-panel p-6 text-center">
                  <p className="font-pixel-title text-sm text-[#F0C66A]">
                    {activeTab === 'inventory'
                      ? 'SIN AVATARES DESBLOQUEADOS EN ESTA FRANQUICIA'
                      : 'PRÓXIMAMENTE MÁS AVATARES'}
                  </p>
                  <p className="mt-2 font-pixel-body text-sm text-[#D8CCB6]">
                    {activeTab === 'inventory'
                      ? `Explora la pestaña Tienda para probar la animación de los personajes disponibles y desbloquearlos con ${currencyName}.`
                      : 'Esta franquicia ya está preparada en el catálogo extensible y recibirá nuevos personajes en próximas actualizaciones.'}
                  </p>
                  <div className="mt-4 flex flex-wrap justify-center gap-2.5">
                    {activeTab === 'inventory' && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('store');
                          setFranchiseFilter('all');
                        }}
                        className="rpg-btn rpg-btn-gold min-h-[44px] px-4 py-2 font-pixel-title text-xs"
                      >
                        IR A LA TIENDA
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setFranchiseFilter('all')}
                      className="rpg-btn rpg-btn-slate min-h-[44px] px-4 py-2 font-pixel-title text-xs"
                    >
                      VER TODAS LAS FRANQUICIAS
                    </button>
                  </div>
                </div>
              )}

              {/* Economy & Separation Transparency Block */}
              <div
                data-testid={
                  economyMode === 'guest'
                    ? 'store-guest-notice'
                    : 'store-account-notice'
                }
                className="rpg-panel-slate border-2 border-[#2A3856] bg-[#131A30]/90 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-pixel-hud text-lg tracking-[0.12em] text-[#F0C66A] uppercase">
                    {economyMode === 'guest'
                      ? `MODO INVITADO · ${currencyName.toUpperCase()}`
                      : `CUENTA REGISTRADA · ${currencyName.toUpperCase()}`}
                  </p>
                  <span className="font-pixel-hud text-base text-[#77D8D5]">
                    CLÁSICA E INFINITO
                  </span>
                </div>
                <p className="mt-1.5 font-pixel-body text-xs sm:text-sm leading-relaxed text-[#C4D0E5]">
                  {economyMode === 'guest'
                    ? economyNotice ?? GUEST_ECONOMY_LIMITATIONS_NOTICE
                    : `Gana ${currencyName} completando partidas en Torre Clásica y Modo Infinito. Tu saldo y tus avatares desbloqueados se sincronizan con tu cuenta y permanecen independientes del modo invitado. Puedes probar la demostración animada de cualquier avatar incluso antes de desbloquearlo.`}
                </p>
              </div>
            </section>
          )}

          {/* Right Column: Live Two-Platform JRPG Demonstration Stage */}
          <aside
            aria-label="Demostración animada del avatar seleccionado"
            className="rpg-panel-cyan p-5"
          >
            <div className="flex items-center justify-between gap-3 border-b-2 border-[#2E4266] pb-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="rpg-inset flex h-14 w-14 shrink-0 items-center justify-center bg-[#0C1224]">
                  <AvatarPortrait
                    avatarId={inspectedAvatar.id}
                    size={48}
                    alt={`Retrato de ${inspectedAvatar.name}`}
                  />
                </div>
                <div className="min-w-0">
                  <p className="font-pixel-hud text-base tracking-[0.14em] text-[#77D8D5] uppercase">
                    {inspectedAvatar.franchiseLabel}
                  </p>
                  <h2 className="truncate font-pixel-title text-sm sm:text-base text-[#FFFDF7] px-text-shadow">
                    {inspectedAvatar.name}
                  </h2>
                </div>
              </div>

              <span className="border-2 border-[#2D4468] bg-[#0F172D] px-2.5 py-1 font-pixel-hud text-base tracking-wider tabular-nums text-[#F0C66A] shrink-0">
                {(totalDemoDurationMs / 1000).toFixed(1)}S
              </span>
            </div>

            {/* Official Anime Tower Demonstration Stage (reuses shared TowerScene) */}
            <div
              data-testid="avatar-demo-stage"
              data-demo-playing={isDemoPlaying ? 'true' : 'false'}
              data-demo-phase={demoPhase}
              data-demo-avatar={inspectedAvatar.id}
              className="rpg-inset relative mt-4 flex flex-col overflow-hidden bg-[#0C1328]"
            >
              <div className="relative h-[300px] sm:h-[330px] w-full overflow-hidden">
                <TowerScene
                  topicId="default"
                  towerId="anime-tower"
                  mode="classic"
                  participants={demoParticipants}
                  focusFloor={demoFloor}
                  cameraMode="zoom"
                  layout="embedded"
                  showBackdrop
                  showFloorBadges={false}
                  testId="avatar-store-anime-tower-scene"
                  className="h-full w-full min-h-0 sm:min-h-0"
                />
              </div>

              {/* Quick Individual Animation Preview Controls (available for owned & locked avatars) */}
              <div className="relative z-10 grid grid-cols-4 gap-1.5 border-t-2 border-[#203052] bg-[#0D1429]/95 px-2.5 py-2">
                {(
                  [
                    { id: 'idle', label: 'REPOSO' },
                    { id: 'climb', label: 'ESCALAR' },
                    { id: 'victory', label: 'VICTORIA' },
                    { id: 'defeat', label: 'DERROTA' },
                  ] as const
                ).map((item) => {
                  const active = demoPhase === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={active}
                      data-testid={`avatar-demo-state-${item.id}`}
                      disabled={isDemoPlaying}
                      onClick={() => handlePreviewSingleState(item.id)}
                      className={`min-h-[40px] border-2 px-1.5 py-1 font-pixel-hud text-xs tracking-wider transition-colors ${
                        active
                          ? 'border-[#F0C66A] bg-[#243458] text-[#FCE6A6]'
                          : 'border-[#27385B] bg-[#121B34] text-[#9EB2D4] hover:border-[#4A6799] hover:text-[#FFFDF7]'
                      } ${isDemoPlaying ? 'opacity-60 cursor-wait' : 'cursor-pointer'}`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              {/* Clean Live Stage Phase Caption */}
              <div className="relative z-10 flex w-full items-center justify-between border-t-2 border-[#203052] bg-[#0B1022] px-3 py-2 font-pixel-hud text-base tracking-[0.12em] uppercase">
                <span className="text-[#9EB2D4]">
                  {isDemoPlaying ? 'ANIME TOWER · DEMO' : 'ANIME TOWER'}
                </span>
                <span
                  data-testid="avatar-demo-phase-label"
                  className={
                    isVictoryBeat
                      ? 'text-[#FCE6A6]'
                      : demoPhase === 'defeat'
                        ? 'text-[#F2ACA6]'
                        : demoPhase === 'climb'
                          ? 'text-[#77D8D5]'
                          : 'text-[#D8CCB6]'
                  }
                >
                  {getStoreDemoPhaseLabel(demoPhase)}
                </span>
              </div>
            </div>

            {/* Single Unified Animation Demonstration Trigger */}
            <div className="mt-4">
              <motion.button
                type="button"
                data-testid="avatar-demo-btn"
                disabled={isDemoPlaying}
                aria-busy={isDemoPlaying}
                onClick={handleStartDemo}
                whileHover={isDemoPlaying ? undefined : { y: -1 }}
                whileTap={isDemoPlaying ? undefined : { scale: 0.98 }}
                transition={MICRO_INTERACTION_TRANSITION}
                className={`rpg-btn min-h-[48px] w-full px-4 py-2.5 font-pixel-title text-xs tracking-wider ${
                  isDemoPlaying
                    ? 'rpg-btn-slate opacity-85 cursor-wait'
                    : 'rpg-btn-cyan'
                }`}
              >
                {isDemoPlaying ? (
                  <>
                    <PixelIcon
                      name="hourglass"
                      size={15}
                      className="animate-px-float"
                    />
                    Reproduciendo...
                  </>
                ) : (
                  <>
                    <PixelUiIcon name="play" size={16} />
                    PROBAR ANIMACIÓN
                  </>
                )}
              </motion.button>
            </div>

            <div className="mt-4 space-y-1.5 border-t-2 border-[#27395A] pt-3 font-pixel-hud text-base tracking-wider text-[#9EB2D4] tabular-nums">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>PRECIO</span>
                <span className="inline-flex items-center gap-1.5 text-[#F0C66A]">
                  {inspectedView.price === 0 ? (
                    'GRATIS'
                  ) : (
                    <>
                      <PixelIcon name="star" size={14} />
                      {inspectedView.price}
                    </>
                  )}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>ESTADO</span>
                <span
                  data-testid="inspector-avatar-status"
                  className={
                    inspectedView.equipped
                      ? 'text-[#77D8D5]'
                      : inspectedView.unlocked
                        ? 'text-[#7FB5A4]'
                        : canAffordInspected
                          ? 'text-[#F0C66A]'
                          : 'text-[#F2ACA6]'
                  }
                >
                  {inspectedView.equipped
                    ? 'EQUIPADO'
                    : inspectedView.unlocked
                      ? 'DESBLOQUEADO'
                      : canAffordInspected
                        ? 'DISPONIBLE PARA COMPRAR'
                        : 'BLOQUEADO'}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>ASCENSO</span>
                <span className="text-[#F0C66A]">
                  {inspectedAvatar.ascentProfile.label.toUpperCase()}
                </span>
              </div>
            </div>

            {/* Action Feedback Banner (purchase, insufficient funds, duplicate, equip, DB error) */}
            {actionFeedback && (
              <div
                role={actionFeedback.tone === 'error' ? 'alert' : 'status'}
                data-testid="avatar-action-feedback"
                data-feedback-tone={actionFeedback.tone}
                className={`mt-4 border-2 px-3.5 py-2.5 font-pixel-body text-xs sm:text-sm leading-snug ${
                  actionFeedback.tone === 'success'
                    ? 'border-[#4D8B7A] bg-[#122624] text-[#D7F5EA]'
                    : actionFeedback.tone === 'error'
                      ? 'border-[#B45353] bg-[#261422] text-[#FADAD7]'
                      : 'border-[#4A6491] bg-[#142038] text-[#DCE6F7]'
                }`}
              >
                {actionFeedback.message}
              </div>
            )}

            {/* Primary Purchase / Equip CTA */}
            <div className="mt-5 flex flex-col gap-2.5">
              {inspectedView.unlocked ? (
                <>
                  <motion.button
                    type="button"
                    data-testid="avatar-equip-btn"
                    disabled={
                      isInspectedEquipped ||
                      pendingAction !== 'idle' ||
                      isEconomyLoading ||
                      isEconomyError
                    }
                    aria-busy={pendingAction === 'equip'}
                    onClick={() => void handleEquipInspected()}
                    whileHover={isInspectedEquipped ? undefined : { y: -1 }}
                    whileTap={isInspectedEquipped ? undefined : { scale: 0.98 }}
                    transition={MICRO_INTERACTION_TRANSITION}
                    className={`rpg-btn min-h-[48px] w-full px-4 py-2.5 font-pixel-title text-xs tracking-wider ${
                      isInspectedEquipped
                        ? 'rpg-btn-emerald opacity-95 cursor-default'
                        : pendingAction === 'equip'
                          ? 'rpg-btn-slate opacity-85 cursor-wait'
                          : 'rpg-btn-gold'
                    }`}
                  >
                    {isInspectedEquipped ? (
                      <PixelUiIcon name="check" size={16} />
                    ) : (
                      <PixelIcon name="crown" size={15} />
                    )}
                    {pendingAction === 'equip'
                      ? 'Equipando...'
                      : isInspectedEquipped
                        ? 'EQUIPADO EN PARTIDAS'
                        : 'Equipar'}
                  </motion.button>

                  {onQuickPlayClassic && (
                    <motion.button
                      type="button"
                      data-testid="avatar-test-classic-btn"
                      disabled={pendingAction !== 'idle'}
                      whileHover={{ y: -1 }}
                      whileTap={{ scale: 0.98 }}
                      transition={MICRO_INTERACTION_TRANSITION}
                      onClick={() => {
                        void (async () => {
                          const ok = isInspectedEquipped
                            ? true
                            : await handleEquipInspected();
                          if (ok) {
                            onQuickPlayClassic();
                          }
                        })();
                      }}
                      className="rpg-btn rpg-btn-slate min-h-[44px] w-full px-4 py-2 font-pixel-title text-xs tracking-wider"
                    >
                      <PixelUiIcon name="play" size={16} />
                      Jugar Clásica
                    </motion.button>
                  )}
                </>
              ) : (
                <>
                  <motion.button
                    type="button"
                    data-testid="avatar-purchase-btn"
                    disabled={
                      !canAffordInspected ||
                      pendingAction !== 'idle' ||
                      !onPurchaseAvatar
                    }
                    aria-busy={pendingAction === 'purchase'}
                    onClick={() => void handlePurchaseInspected()}
                    whileHover={canAffordInspected ? { y: -1 } : undefined}
                    whileTap={canAffordInspected ? { scale: 0.98 } : undefined}
                    transition={MICRO_INTERACTION_TRANSITION}
                    className={`rpg-btn min-h-[48px] w-full px-4 py-2.5 font-pixel-title text-xs tracking-wider ${
                      pendingAction === 'purchase'
                        ? 'rpg-btn-slate opacity-85 cursor-wait'
                        : canAffordInspected && onPurchaseAvatar
                          ? 'rpg-btn-gold'
                          : 'rpg-btn-slate opacity-80 cursor-not-allowed'
                    }`}
                  >
                    {canAffordInspected && onPurchaseAvatar ? (
                      <PixelIcon name="spark" size={15} />
                    ) : (
                      <PixelUiIcon name="lock" size={16} />
                    )}
                    {pendingAction === 'purchase'
                      ? 'Comprando...'
                      : isEconomyLoading
                        ? 'Sincronizando...'
                        : isEconomyError
                          ? 'COMPRA NO DISPONIBLE'
                          : canAffordInspected
                            ? `DESBLOQUEAR POR ${inspectedView.price} FRAGMENTOS`
                            : `FALTAN ${inspectedView.missingFragments} FRAGMENTOS`}
                  </motion.button>

                  {isEconomyReady && !inspectedView.canPurchase && (
                    <p
                      data-testid="avatar-insufficient-notice"
                      className="text-center font-pixel-body text-xs text-[#F2ACA6] tabular-nums"
                    >
                      Faltan {inspectedView.missingFragments} {currencyName}.
                    </p>
                  )}

                  {isEconomyError && (
                    <p className="text-center font-pixel-body text-xs text-[#F2ACA6]">
                      Compras bloqueadas sin conexión a base de datos.
                    </p>
                  )}

                  {onQuickPlayClassic && (
                    <motion.button
                      type="button"
                      data-testid="avatar-test-classic-btn"
                      onClick={onQuickPlayClassic}
                      whileHover={{ y: -1 }}
                      whileTap={{ scale: 0.98 }}
                      transition={MICRO_INTERACTION_TRANSITION}
                      className="rpg-btn rpg-btn-slate min-h-[44px] w-full px-4 py-2 font-pixel-title text-xs tracking-wider"
                    >
                      <PixelUiIcon name="play" size={16} />
                      Jugar Clásica
                    </motion.button>
                  )}
                </>
              )}
            </div>

            {inspectedAvatar.licenseNotice && (
              <p className="mt-4 border-t-2 border-[#27395A] pt-3 font-pixel-body text-xs leading-relaxed text-[#A8B6CE]">
                {inspectedAvatar.licenseNotice}
              </p>
            )}
          </aside>
        </div>
      </main>
    </div>
  );
};
