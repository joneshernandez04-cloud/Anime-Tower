import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AVATAR_CATALOG,
  AVATAR_FRANCHISES,
  DEFAULT_AVATAR_ID,
  getAvatarById,
  getAvatarPreviewDurationMs,
  getAvatarsByFranchise,
  type AvatarAnimationName,
  type AvatarAscentVfxSpec,
  type AvatarDefinition,
  type AvatarFranchiseFilter,
} from '../game/avatarCatalog';
import {
  PREVIEW_HIDDEN_TETHER,
  advanceAscentElapsedMs,
  getDemoPhaseLabel,
  getPreviewStageAnchor,
  sampleAvatarPreviewDemoFrame,
  type AvatarPreviewDemoPhase,
} from '../game/avatarPreviewDemo';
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
import { AvatarPortrait, AvatarSprite } from './AvatarSprite';
import type { AscentTetherSample } from './TowerVisual';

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

const DEMO_STAGE_WIDTH_PX = 268;
const DEMO_STAGE_HEIGHT_PX = 256;
const DEMO_STAGE_AXIS_X_PX = DEMO_STAGE_WIDTH_PX / 2; // 134px centered
const DEMO_LOWER_PLATFORM_Y_PX = 230;
const DEMO_LOWER_PLATFORM_WIDTH_PX = 172;
const DEMO_UPPER_PLATFORM_WIDTH_PX = 148;

const DEMO_FEET_PARTICLES = [
  { sx: '-18px', sy: '-10px', size: 4, delay: '0ms' },
  { sx: '-10px', sy: '-16px', size: 5, delay: '25ms' },
  { sx: '0px', sy: '-18px', size: 4, delay: '15ms' },
  { sx: '10px', sy: '-16px', size: 5, delay: '30ms' },
  { sx: '18px', sy: '-10px', size: 4, delay: '45ms' },
] as const;

const DEMO_VICTORY_SPARKLES = [
  { left: '24%', top: '34%', size: 5, delay: '0ms', fx: '-14px', fy: '-16px' },
  { left: '74%', top: '32%', size: 5, delay: '140ms', fx: '14px', fy: '-18px' },
  { left: '34%', top: '24%', size: 4, delay: '280ms', fx: '-10px', fy: '-20px' },
  { left: '64%', top: '22%', size: 4, delay: '420ms', fx: '10px', fy: '-20px' },
] as const;

interface ActiveDemoSession {
  rafId: number | null;
  lastTimestamp: number | null;
  elapsedMs: number;
  avatar: AvatarDefinition;
  originX: number;
  originY: number;
  destX: number;
  destY: number;
  reducedMotion: boolean;
  launchBurstFired: boolean;
  landBurstFired: boolean;
}

interface DemoVisualState {
  phase: AvatarPreviewDemoPhase;
  animation: AvatarAnimationName;
  frameIndex: number | undefined;
  activePlatform: 'lower' | 'upper';
}

const DemoFeetVfx: React.FC<{
  burstKey: number;
  vfx?: AvatarAscentVfxSpec;
  anchorX: number;
  anchorY: number;
}> = ({ burstKey, vfx, anchorX, anchorY }) => {
  if (!vfx || burstKey <= 0) return null;
  return (
    <span
      key={`demo-vfx-${burstKey}`}
      aria-hidden="true"
      className="pointer-events-none absolute z-0"
      style={{ left: `${anchorX}px`, top: `${anchorY - 3}px` }}
    >
      {DEMO_FEET_PARTICLES.map((p, idx) => (
        <span
          key={idx}
          className="absolute block animate-px-feet-vfx"
          style={
            {
              left: '0px',
              top: '0px',
              width: `${p.size}px`,
              height: `${p.size}px`,
              backgroundColor:
                idx % 2 === 0 ? vfx.primaryColor : vfx.secondaryColor,
              boxShadow: '0 0 0 1px #080B16',
              '--sx': p.sx,
              '--sy': p.sy,
              animationDelay: p.delay,
            } as React.CSSProperties
          }
        />
      ))}
    </span>
  );
};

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
  const [demoVisual, setDemoVisual] = useState<DemoVisualState>({
    phase: 'idle_start',
    animation: 'idle',
    frameIndex: undefined,
    activePlatform: 'lower',
  });
  const [launchBurstKey, setLaunchBurstKey] = useState(0);
  const [landBurstKey, setLandBurstKey] = useState(0);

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
  const stageAnchor = useMemo(
    () => getPreviewStageAnchor(inspectedAvatar),
    [inspectedAvatar]
  );
  const totalDemoDurationMs = useMemo(
    () => getAvatarPreviewDurationMs(inspectedAvatar),
    [inspectedAvatar]
  );
  const upperPlatformY =
    DEMO_LOWER_PLATFORM_Y_PX - inspectedAvatar.previewProfile.climbDistancePx;
  const supportsElasticTether =
    inspectedAvatar.renderKind === 'spritesheet' &&
    inspectedAvatar.ascentProfile.style === 'elastic-grapple';

  // Imperative DOM refs for smooth 60fps demo motion with zero React transform conflicts
  const climberNodeRef = useRef<HTMLDivElement | null>(null);
  const climberShadowRef = useRef<HTMLSpanElement | null>(null);
  const tetherSvgRef = useRef<SVGSVGElement | null>(null);
  const tetherOutlineRef = useRef<SVGLineElement | null>(null);
  const tetherFillRef = useRef<SVGLineElement | null>(null);
  const tetherShadeRef = useRef<SVGLineElement | null>(null);
  const tetherGripRef = useRef<SVGRectElement | null>(null);

  const demoSessionRef = useRef<ActiveDemoSession | null>(null);
  const demoVisualRef = useRef<DemoVisualState>(demoVisual);
  demoVisualRef.current = demoVisual;
  const stageAnchorRef = useRef(stageAnchor);
  stageAnchorRef.current = stageAnchor;

  const updateTetherDom = useCallback((tether: AscentTetherSample) => {
    const svg = tetherSvgRef.current;
    if (!svg) return;
    if (!tether.visible || tether.opacity <= 0.01) {
      svg.style.opacity = '0';
      return;
    }

    svg.style.opacity = tether.opacity.toFixed(2);
    const x1 = tether.fromX.toFixed(1);
    const y1 = tether.fromY.toFixed(1);
    const x2 = tether.toX.toFixed(1);
    const y2 = tether.toY.toFixed(1);

    const outline = tetherOutlineRef.current;
    if (outline) {
      outline.setAttribute('x1', x1);
      outline.setAttribute('y1', y1);
      outline.setAttribute('x2', x2);
      outline.setAttribute('y2', y2);
    }
    const fill = tetherFillRef.current;
    if (fill) {
      fill.setAttribute('x1', x1);
      fill.setAttribute('y1', y1);
      fill.setAttribute('x2', x2);
      fill.setAttribute('y2', y2);
    }
    const shade = tetherShadeRef.current;
    if (shade) {
      shade.setAttribute('x1', (tether.fromX + 1.5).toFixed(1));
      shade.setAttribute('y1', y1);
      shade.setAttribute('x2', (tether.toX + 1.5).toFixed(1));
      shade.setAttribute('y2', y2);
    }
    const grip = tetherGripRef.current;
    if (grip) {
      if (tether.anchored) {
        grip.setAttribute('x', (tether.toX - 4).toFixed(1));
        grip.setAttribute('y', (tether.toY - 2.5).toFixed(1));
        grip.style.opacity = '1';
      } else {
        grip.style.opacity = '0';
      }
    }
  }, []);

  const applyDemoTransform = useCallback(
    (
      feetX: number,
      feetY: number,
      airborneFactor: number,
      spriteOffsetY: number = 0,
      tether: AscentTetherSample = PREVIEW_HIDDEN_TETHER
    ) => {
      const m = stageAnchorRef.current;
      const leftPx = Math.round((feetX - m.anchorX) * 100) / 100;
      const topPx = Math.round((feetY - m.anchorY + spriteOffsetY) * 100) / 100;

      const node = climberNodeRef.current;
      if (node) {
        node.style.transform = `translate3d(${leftPx}px, ${topPx}px, 0)`;
      }

      const shadow = climberShadowRef.current;
      if (shadow) {
        const scaleX = Math.max(0.45, 1 - airborneFactor * 0.45);
        const opacity = Math.max(0.16, 0.56 - airborneFactor * 0.36);
        const shadowCounterY = Math.round(-spriteOffsetY * 100) / 100;
        shadow.style.transform = `translate3d(-50%, ${shadowCounterY}px, 0) scaleX(${scaleX.toFixed(2)})`;
        shadow.style.opacity = opacity.toFixed(2);
      }

      updateTetherDom(tether);
    },
    [updateTetherDom]
  );

  const cancelDemoAndReset = useCallback(() => {
    const session = demoSessionRef.current;
    if (session?.rafId !== null && session?.rafId !== undefined) {
      window.cancelAnimationFrame(session.rafId);
    }
    demoSessionRef.current = null;
    applyDemoTransform(
      DEMO_STAGE_AXIS_X_PX,
      DEMO_LOWER_PLATFORM_Y_PX,
      0,
      0,
      PREVIEW_HIDDEN_TETHER
    );
    const resetVisual: DemoVisualState = {
      phase: 'idle_start',
      animation: 'idle',
      frameIndex: undefined,
      activePlatform: 'lower',
    };
    demoVisualRef.current = resetVisual;
    setDemoVisual(resetVisual);
    setIsDemoPlaying(false);
  }, [applyDemoTransform]);

  // Position character cleanly on the lower platform whenever the inspected avatar changes
  // and immediately cancel any in-flight demo from the previous avatar.
  useLayoutEffect(() => {
    cancelDemoAndReset();
  }, [inspectedAvatar.id, cancelDemoAndReset]);

  // Clean up animation resources on tab hide or screen exit (unmount)
  useEffect(() => {
    const unsubscribe = subscribePageVisibility((hidden) => {
      if (hidden && demoSessionRef.current) {
        cancelDemoAndReset();
      }
    });

    return () => {
      unsubscribe();
      const session = demoSessionRef.current;
      if (session?.rafId !== null && session?.rafId !== undefined) {
        window.cancelAnimationFrame(session.rafId);
      }
      demoSessionRef.current = null;
    };
  }, [cancelDemoAndReset]);

  const handleStartDemo = useCallback(() => {
    // Hard guard against simultaneous/duplicate playback
    if (demoSessionRef.current !== null || isDemoPlaying || isDocumentHidden()) {
      return;
    }

    const reducedMotion =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

    const session: ActiveDemoSession = {
      rafId: null,
      lastTimestamp: null,
      elapsedMs: 0,
      avatar: inspectedAvatar,
      originX: DEMO_STAGE_AXIS_X_PX,
      originY: DEMO_LOWER_PLATFORM_Y_PX,
      destX: DEMO_STAGE_AXIS_X_PX,
      destY: upperPlatformY,
      reducedMotion,
      launchBurstFired: false,
      landBurstFired: false,
    };

    demoSessionRef.current = session;
    setIsDemoPlaying(true);

    const startVisual: DemoVisualState = {
      phase: 'idle_start',
      animation: 'idle',
      frameIndex: 0,
      activePlatform: 'lower',
    };
    demoVisualRef.current = startVisual;
    setDemoVisual(startVisual);
    applyDemoTransform(
      session.originX,
      session.originY,
      0,
      0,
      PREVIEW_HIDDEN_TETHER
    );

    const tick = (now: number) => {
      const current = demoSessionRef.current;
      if (!current || current !== session) return;

      const clock = advanceAscentElapsedMs(
        current.elapsedMs,
        current.lastTimestamp,
        now
      );
      current.elapsedMs = clock.elapsedMs;
      current.lastTimestamp = clock.lastTimestamp;

      const sample = sampleAvatarPreviewDemoFrame({
        avatar: current.avatar,
        elapsedMs: current.elapsedMs,
        originX: current.originX,
        originY: current.originY,
        destX: current.destX,
        destY: current.destY,
        reducedMotion: current.reducedMotion,
      });

      applyDemoTransform(
        sample.x,
        sample.y,
        sample.airborneFactor,
        sample.spriteOffsetY,
        sample.tether
      );

      if (sample.phase === 'travel' && !current.launchBurstFired) {
        current.launchBurstFired = true;
        if (!current.reducedMotion) {
          setLaunchBurstKey((k) => k + 1);
        }
      }

      if (sample.phase === 'land' && !current.landBurstFired) {
        current.landBurstFired = true;
        if (!current.reducedMotion) {
          setLandBurstKey((k) => k + 1);
        }
      }

      const prevVis = demoVisualRef.current;
      if (
        prevVis.phase !== sample.phase ||
        prevVis.animation !== sample.animation ||
        prevVis.frameIndex !== sample.frameIndex ||
        prevVis.activePlatform !== sample.activePlatform
      ) {
        const nextVis: DemoVisualState = {
          phase: sample.phase,
          animation: sample.animation,
          frameIndex: sample.frameIndex,
          activePlatform: sample.activePlatform,
        };
        demoVisualRef.current = nextVis;
        setDemoVisual(nextVis);
      }

      if (sample.completed) {
        demoSessionRef.current = null;
        setIsDemoPlaying(false);
        return;
      }

      current.rafId = window.requestAnimationFrame(tick);
    };

    session.rafId = window.requestAnimationFrame(tick);
  }, [applyDemoTransform, inspectedAvatar, isDemoPlaying, upperPlatformY]);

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

  const lowerPlatformActive = demoVisual.activePlatform === 'lower';
  const upperPlatformActive = demoVisual.activePlatform === 'upper';
  const isVictoryBeat = isDemoPlaying && demoVisual.phase === 'victory';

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
            <button
              type="button"
              data-testid="avatars-back-btn"
              onClick={onBack}
              className="rpg-btn rpg-btn-slate min-h-[44px] px-3.5 py-2 font-pixel-body text-sm sm:text-base font-bold shrink-0"
            >
              <PixelIcon name="arrowLeft" size={18} />
              Volver
            </button>
            <div className="hidden sm:block">
              <AnimeTowerEmblem compact />
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5">
            <div className="hidden lg:flex items-center gap-2 border-2 border-[#394D70] bg-[#0F162A] px-3 py-1.5 font-pixel-hud text-lg tracking-wider text-[#F0C66A]">
              <PixelIcon name="star" size={15} />
              <span>ACTIVO:</span>
              <span className="text-[#FFFDF7]">{activeAvatar.name.toUpperCase()}</span>
            </div>
            <button
              type="button"
              onClick={onToggleSound}
              aria-label={soundEnabled ? 'Silenciar sonido' : 'Activar sonido'}
              className="rpg-btn rpg-btn-slate h-11 w-11 p-0"
            >
              <PixelIcon name={soundEnabled ? 'soundOn' : 'soundOff'} size={18} />
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Abrir configuración"
              className="rpg-btn rpg-btn-slate h-11 w-11 p-0"
            >
              <PixelIcon name="gear" size={18} />
            </button>
          </div>
        </div>
      </header>

      {/* Main Avatar Collection Stage */}
      <main className="safe-bottom-bar relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 py-6 sm:px-8 sm:py-8">
        {/* Heading + Wallet Strip + Tabs Row */}
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <p className="font-pixel-hud text-xl tracking-[0.16em] text-[#77D8D5] px-text-shadow uppercase">
              TIENDA E INVENTARIO · {currencyName.toUpperCase()}
            </p>
            <h1 className="mt-1 font-pixel-title text-xl sm:text-2xl lg:text-3xl leading-[1.35] text-[#F0C66A] px-text-shadow-lg">
              AVATARES DE LA TORRE
            </h1>
            <p className="mt-2 font-pixel-body text-sm sm:text-base text-[#D8CCB6] px-text-shadow">
              Prueba la secuencia completa de cualquier avatar, desbloquea personajes con{' '}
              <strong className="text-[#FFFDF7]">{currencyName}</strong> y equípalos para{' '}
              <strong className="text-[#FFFDF7]">Torre Clásica</strong> y{' '}
              <strong className="text-[#FFFDF7]">Modo Infinito</strong>.
            </p>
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
              <span className="mt-0.5 shrink-0">
                <PixelIcon name="alert" size={20} />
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
                <PixelIcon name="restart" size={14} />
                REINTENTAR
              </button>
            )}
          </div>
        )}

        {/* Section Tabs Row */}
        <div
          role="tablist"
          aria-label="Secciones de avatares"
          className="mt-5 flex flex-wrap items-center gap-2"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'store'}
            data-testid="avatars-tab-store"
            onClick={() => setActiveTab('store')}
            className={`rpg-btn min-h-[44px] px-4 py-2 font-pixel-title text-xs tracking-wider ${
              activeTab === 'store' ? 'rpg-btn-gold' : 'rpg-btn-slate'
            }`}
          >
            <PixelIcon name="spark" size={14} />
            TIENDA ({AVATAR_CATALOG.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'inventory'}
            data-testid="avatars-tab-inventory"
            onClick={() => setActiveTab('inventory')}
            className={`rpg-btn min-h-[44px] px-4 py-2 font-pixel-title text-xs tracking-wider ${
              activeTab === 'inventory' ? 'rpg-btn-cyan' : 'rpg-btn-slate'
            }`}
          >
            <PixelIcon name="shield" size={14} />
            INVENTARIO ({unlockedCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'history'}
            data-testid="avatars-tab-history"
            onClick={() => setActiveTab('history')}
            className={`rpg-btn min-h-[44px] px-4 py-2 font-pixel-title text-xs tracking-wider ${
              activeTab === 'history' ? 'rpg-btn-emerald' : 'rpg-btn-slate'
            }`}
          >
            <PixelIcon name="clock" size={14} />
            HISTORIAL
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
              className={`rpg-btn min-h-[44px] px-3.5 py-1.5 font-pixel-hud text-lg tracking-wider ${
                franchiseFilter === 'all' ? 'rpg-btn-cyan' : 'rpg-btn-slate'
              }`}
            >
              TODAS (
              {activeTab === 'inventory' ? unlockedCount : AVATAR_CATALOG.length})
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
                  className={`rpg-btn min-h-[44px] px-3.5 py-1.5 font-pixel-hud text-lg tracking-wider ${
                    isSelected ? 'rpg-btn-gold' : 'rpg-btn-slate'
                  }`}
                >
                  {franchise.label.toUpperCase()} ({count})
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
                  {visibleAvatars.map((avatar) => {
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
                      cardStatusLabel = 'DISPONIBLE PARA COMPRAR';
                      cardStatusColor = 'text-[#F0C66A]';
                    } else if (isEconomyReady && view.missingFragments > 0) {
                      cardStatusLabel = `BLOQUEADO · FALTAN ${view.missingFragments}`;
                      cardStatusColor = 'text-[#F2ACA6]';
                    }

                    return (
                      <button
                        key={avatar.id}
                        type="button"
                        data-testid={`avatar-card-${avatar.id}`}
                        data-avatar-status={view.status}
                        aria-pressed={isSelectedForInspection}
                        onClick={() => setInspectedAvatarId(avatar.id)}
                        className={`group flex flex-col justify-between p-4 sm:p-5 text-left transition-colors cursor-pointer ${
                          isSelectedForInspection
                            ? 'rpg-panel-gold'
                            : isEquipped
                              ? 'rpg-panel-cyan'
                              : 'rpg-panel hover:bg-[#232F4D]'
                        }`}
                      >
                        <div className="flex items-start gap-4">
                          <div className="rpg-inset relative flex h-20 w-20 shrink-0 items-center justify-center bg-[#0C1224]">
                            <AvatarPortrait
                              avatarId={avatar.id}
                              size={64}
                              alt={`Retrato de ${avatar.name}`}
                            />
                            {!view.unlocked && (
                              <span
                                aria-hidden="true"
                                className="absolute right-1 bottom-1 flex h-6 w-6 items-center justify-center border border-[#3B4C70] bg-[#0B1020]/95"
                              >
                                <PixelIcon name="lock" size={12} />
                              </span>
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <p className="font-pixel-hud text-base tracking-[0.12em] text-[#77D8D5] uppercase">
                              {avatar.franchiseLabel}
                            </p>
                            <h2 className="mt-0.5 font-pixel-title text-sm sm:text-base leading-snug text-[#FFFDF7] group-hover:text-[#F0C66A] px-text-shadow">
                              {avatar.name}
                            </h2>
                            <p className="mt-1 font-pixel-body text-xs sm:text-sm text-[#C4D0E5]">
                              {avatar.title}
                            </p>
                          </div>
                        </div>

                        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t-2 border-[#2D3C5C] pt-3">
                          <span className="font-pixel-hud text-lg tracking-wider tabular-nums text-[#F0C66A]">
                            {view.price === 0
                              ? 'INICIAL · GRATIS'
                              : `${view.price} FRAGMENTOS`}
                          </span>
                          <span
                            data-testid={`avatar-card-status-${avatar.id}`}
                            className={`font-pixel-title text-[10px] tracking-wider uppercase tabular-nums ${cardStatusColor}`}
                          >
                            {cardStatusLabel}
                          </span>
                        </div>
                      </button>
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

            {/* Two-Platform Pixel-Art JRPG Demonstration Stage (generous headroom, zero clipping) */}
            <div
              data-testid="avatar-demo-stage"
              data-demo-playing={isDemoPlaying ? 'true' : 'false'}
              data-demo-phase={demoVisual.phase}
              data-demo-avatar={inspectedAvatar.id}
              className="rpg-inset relative mt-4 flex flex-col items-center justify-center overflow-hidden bg-gradient-to-b from-[#0C1328] via-[#131F3F] to-[#1A294B] px-3 pt-3 pb-3"
            >
              <div
                className="relative mx-auto select-none"
                style={{
                  width: `${DEMO_STAGE_WIDTH_PX}px`,
                  height: `${DEMO_STAGE_HEIGHT_PX}px`,
                }}
              >
                {/* Pixel-Art Tower Chamber Masonry Backdrop (centered on 50% axis) */}
                <svg
                  aria-hidden="true"
                  width={DEMO_STAGE_WIDTH_PX}
                  height={DEMO_STAGE_HEIGHT_PX}
                  viewBox={`0 0 ${DEMO_STAGE_WIDTH_PX / 2} ${DEMO_STAGE_HEIGHT_PX / 2}`}
                  shapeRendering="crispEdges"
                  className="pointer-events-none absolute inset-0 z-0 h-full w-full"
                >
                  {/* Central structural tower shaft */}
                  <rect x="33" y="24" width="68" height="96" fill="#152142" />
                  <rect x="32" y="24" width="2" height="96" fill="#080B16" />
                  <rect x="100" y="24" width="2" height="96" fill="#080B16" />

                  {/* Side carved architectural pillars */}
                  <rect x="34" y="24" width="4" height="96" fill="#23345B" />
                  <rect x="35" y="24" width="1" height="96" fill="#3B5587" />
                  <rect x="96" y="24" width="4" height="96" fill="#23345B" />
                  <rect x="98" y="24" width="1" height="96" fill="#172444" />

                  {/* Subtle horizontal masonry joints */}
                  <rect x="38" y="42" width="58" height="1" fill="#1B2A52" />
                  <rect x="38" y="58" width="58" height="1" fill="#1B2A52" />
                  <rect x="38" y="88" width="58" height="1" fill="#1B2A52" />
                  <rect x="38" y="104" width="58" height="1" fill="#1B2A52" />

                  {/* Upper & lower symmetrical arched pixel windows */}
                  <rect x="61" y="34" width="12" height="16" fill="#0D162E" />
                  <rect x="63" y="32" width="8" height="2" fill="#0D162E" />
                  <rect x="63" y="36" width="8" height="12" fill="#26406E" />
                  <rect x="66" y="36" width="2" height="12" fill="#0D162E" />

                  <rect x="61" y="86" width="12" height="16" fill="#0D162E" />
                  <rect x="63" y="84" width="8" height="2" fill="#0D162E" />
                  <rect x="63" y="88" width="8" height="12" fill="#20365F" />
                  <rect x="66" y="88" width="2" height="12" fill="#0D162E" />

                  {/* Symmetric wall torches on both floors */}
                  <rect x="44" y="46" width="2" height="5" fill="#7D5432" />
                  <rect x="44" y="43" width="2" height="3" fill="#F0C66A" />
                  <rect x="88" y="46" width="2" height="5" fill="#7D5432" />
                  <rect x="88" y="43" width="2" height="3" fill="#F0C66A" />

                  <rect x="44" y="96" width="2" height="5" fill="#7D5432" />
                  <rect x="44" y="93" width="2" height="3" fill="#F0C66A" />
                  <rect x="88" y="96" width="2" height="5" fill="#7D5432" />
                  <rect x="88" y="93" width="2" height="3" fill="#F0C66A" />
                </svg>

                {/* Subtle summit light beam during victory beat */}
                {isVictoryBeat && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute top-0 left-1/2 z-0 h-full w-24 -translate-x-1/2 opacity-30"
                    style={{
                      background: `linear-gradient(180deg, ${inspectedAvatar.accentHex} 0%, transparent 78%)`,
                    }}
                  />
                )}

                {/* Victory pixel sparkles around upper platform during celebration */}
                {isVictoryBeat && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 z-10 overflow-visible"
                  >
                    {DEMO_VICTORY_SPARKLES.map((fw, idx) => (
                      <span
                        key={idx}
                        className="absolute block animate-px-firework"
                        style={
                          {
                            left: fw.left,
                            top: fw.top,
                            width: `${fw.size}px`,
                            height: `${fw.size}px`,
                            backgroundColor:
                              idx % 2 === 0 ? '#FCE6A6' : inspectedAvatar.accentHex,
                            boxShadow: '0 0 0 1px #080B16',
                            '--fx': fw.fx,
                            '--fy': fw.fy,
                            animationDelay: fw.delay,
                          } as React.CSSProperties
                        }
                      />
                    ))}
                  </div>
                )}

                {/* Upper Destination Platform (Piso 2) */}
                <div
                  data-testid="avatar-demo-platform-upper"
                  aria-hidden="true"
                  className="pointer-events-none absolute left-1/2 z-10 -translate-x-1/2"
                  style={{
                    top: `${upperPlatformY}px`,
                    width: `${DEMO_UPPER_PLATFORM_WIDTH_PX}px`,
                    height: '12px',
                  }}
                >
                  <svg
                    width={DEMO_UPPER_PLATFORM_WIDTH_PX}
                    height="12"
                    viewBox={`0 0 ${DEMO_UPPER_PLATFORM_WIDTH_PX / 2} 6`}
                    shapeRendering="crispEdges"
                    className="block h-full w-full"
                  >
                    <rect
                      x="0"
                      y="0"
                      width={DEMO_UPPER_PLATFORM_WIDTH_PX / 2}
                      height="1"
                      fill={upperPlatformActive ? '#F0C66A' : '#6A8CC4'}
                    />
                    <rect
                      x="1"
                      y="1"
                      width={DEMO_UPPER_PLATFORM_WIDTH_PX / 2 - 2}
                      height="3"
                      fill={upperPlatformActive ? '#3D4E78' : '#25375D'}
                    />
                    <rect
                      x="2"
                      y="4"
                      width={DEMO_UPPER_PLATFORM_WIDTH_PX / 2 - 4}
                      height="2"
                      fill="#080B16"
                    />
                    <rect x="6" y="1" width="3" height="2" fill="#182544" />
                    <rect
                      x={DEMO_UPPER_PLATFORM_WIDTH_PX / 2 - 9}
                      y="1"
                      width="3"
                      height="2"
                      fill="#182544"
                    />
                  </svg>
                </div>

                {/* Lower Origin Platform (Piso 1) */}
                <div
                  data-testid="avatar-demo-platform-lower"
                  aria-hidden="true"
                  className="pointer-events-none absolute left-1/2 z-10 -translate-x-1/2"
                  style={{
                    top: `${DEMO_LOWER_PLATFORM_Y_PX}px`,
                    width: `${DEMO_LOWER_PLATFORM_WIDTH_PX}px`,
                    height: '14px',
                  }}
                >
                  <svg
                    width={DEMO_LOWER_PLATFORM_WIDTH_PX}
                    height="14"
                    viewBox={`0 0 ${DEMO_LOWER_PLATFORM_WIDTH_PX / 2} 7`}
                    shapeRendering="crispEdges"
                    className="block h-full w-full"
                  >
                    <rect
                      x="0"
                      y="0"
                      width={DEMO_LOWER_PLATFORM_WIDTH_PX / 2}
                      height="1"
                      fill={lowerPlatformActive ? '#77D8D5' : '#5E80B8'}
                    />
                    <rect
                      x="1"
                      y="1"
                      width={DEMO_LOWER_PLATFORM_WIDTH_PX / 2 - 2}
                      height="4"
                      fill="#223254"
                    />
                    <rect
                      x="3"
                      y="5"
                      width={DEMO_LOWER_PLATFORM_WIDTH_PX / 2 - 6}
                      height="2"
                      fill="#080B16"
                    />
                    <rect x="8" y="2" width="4" height="2" fill="#15203A" />
                    <rect
                      x={DEMO_LOWER_PLATFORM_WIDTH_PX / 2 - 12}
                      y="2"
                      width="4"
                      height="2"
                      fill="#15203A"
                    />
                  </svg>
                </div>

                {/* Behind-sprite Elastic Tether Layer (generic: active for any elastic-grapple avatar) */}
                {supportsElasticTether && (
                  <svg
                    ref={tetherSvgRef}
                    aria-hidden="true"
                    data-testid="avatar-demo-elastic-tether"
                    shapeRendering="crispEdges"
                    className="pointer-events-none absolute inset-0 z-20 h-full w-full overflow-visible"
                    style={{ opacity: 0 }}
                  >
                    <line
                      ref={tetherOutlineRef}
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="0"
                      stroke="#080B16"
                      strokeWidth="8"
                      strokeLinecap="square"
                    />
                    <line
                      ref={tetherFillRef}
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="0"
                      stroke="#F6C89E"
                      strokeWidth="4"
                      strokeLinecap="square"
                    />
                    <line
                      ref={tetherShadeRef}
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="0"
                      stroke="#C98C63"
                      strokeWidth="1.5"
                      strokeLinecap="square"
                    />
                    <rect
                      ref={tetherGripRef}
                      x="0"
                      y="0"
                      width="8"
                      height="5"
                      fill="#F6C89E"
                      stroke="#080B16"
                      strokeWidth="1.5"
                      style={{ opacity: 0 }}
                    />
                  </svg>
                )}

                {/* Dedicated Imperative rAF Character Layer (z-30 strictly above platforms & tether) */}
                <div
                  ref={climberNodeRef}
                  data-testid="avatar-demo-character"
                  className="pointer-events-none absolute top-0 left-0 z-30 will-change-transform"
                >
                  <div
                    className="relative"
                    style={{
                      width: `${stageAnchor.width}px`,
                      height: `${stageAnchor.height}px`,
                    }}
                  >
                    {/* Grounded pixel contact shadow */}
                    <span
                      ref={climberShadowRef}
                      aria-hidden="true"
                      className="pointer-events-none absolute z-0 block"
                      style={{
                        left: `${stageAnchor.anchorX}px`,
                        top: `${stageAnchor.anchorY - 2}px`,
                        width: `${Math.round(stageAnchor.width * 0.54)}px`,
                        height: '5px',
                        backgroundColor: '#080B16',
                        opacity: 0.56,
                        transform: 'translate3d(-50%, 0, 0)',
                      }}
                    />

                    {/* Generic profile-driven launch & touchdown feet VFX (always behind sprite) */}
                    <DemoFeetVfx
                      burstKey={launchBurstKey}
                      vfx={inspectedAvatar.ascentProfile.vfx}
                      anchorX={stageAnchor.anchorX}
                      anchorY={stageAnchor.anchorY}
                    />
                    <DemoFeetVfx
                      burstKey={landBurstKey}
                      vfx={
                        inspectedAvatar.ascentProfile.vfx
                          ? {
                              ...inspectedAvatar.ascentProfile.vfx,
                              primaryColor: '#FFFDF7',
                              secondaryColor: inspectedAvatar.accentHex,
                            }
                          : undefined
                      }
                      anchorX={stageAnchor.anchorX}
                      anchorY={stageAnchor.anchorY}
                    />

                    {/* Real reusable AvatarSprite component */}
                    <span className="relative z-10 block">
                      <AvatarSprite
                        avatarId={inspectedAvatar.id}
                        animation={demoVisual.animation}
                        size={inspectedAvatar.previewProfile.stageSpriteWidthPx}
                        frameIndexOverride={
                          isDemoPlaying ? demoVisual.frameIndex : undefined
                        }
                        loopOverride={
                          demoVisual.animation === 'idle' ||
                          demoVisual.animation === 'victory'
                        }
                        resetKey={`${inspectedAvatar.id}-${isDemoPlaying ? 'demo' : 'rest'}`}
                        title={`${inspectedAvatar.name} — demostración animada`}
                      />
                    </span>
                  </div>
                </div>
              </div>

              {/* Clean Live Stage Phase Caption */}
              <div className="relative z-10 mt-2 flex w-full items-center justify-between border-t-2 border-[#203052] pt-2 font-pixel-hud text-base tracking-[0.12em] uppercase">
                <span className="text-[#9EB2D4]">
                  {isDemoPlaying ? 'FASE ACTUAL' : 'LISTO EN PLATAFORMA'}
                </span>
                <span
                  data-testid="avatar-demo-phase-label"
                  className={
                    isVictoryBeat
                      ? 'text-[#FCE6A6]'
                      : isDemoPlaying
                        ? 'text-[#77D8D5]'
                        : 'text-[#D8CCB6]'
                  }
                >
                  {isDemoPlaying
                    ? getDemoPhaseLabel(demoVisual.phase)
                    : 'REPOSO'}
                </span>
              </div>
            </div>

            {/* Single Unified Animation Demonstration Trigger */}
            <div className="mt-4">
              <button
                type="button"
                data-testid="avatar-demo-btn"
                disabled={isDemoPlaying}
                aria-busy={isDemoPlaying}
                onClick={handleStartDemo}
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
                    REPRODUCIENDO...
                  </>
                ) : (
                  <>
                    <span aria-hidden="true">▶</span>
                    PROBAR ANIMACIÓN
                  </>
                )}
              </button>
              <p className="mt-2 text-center font-pixel-body text-xs text-[#9EB2D4]">
                Secuencia completa: reposo · escalada · aterrizaje · victoria · reposo
              </p>
            </div>

            {/* Description & Metadata */}
            <p className="mt-4 font-pixel-body text-sm leading-relaxed text-[#D8CCB6]">
              {inspectedAvatar.description}
            </p>

            <div className="mt-3 space-y-1.5 border-t-2 border-[#27395A] pt-3 font-pixel-hud text-base tracking-wider text-[#9EB2D4] tabular-nums">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>PRECIO</span>
                <span className="text-[#F0C66A]">
                  {inspectedView.price === 0
                    ? 'GRATIS'
                    : `${inspectedView.price} ${currencyName.toUpperCase()}`}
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
              {inspectedAvatar.spritesheet && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    SPRITESHEET {inspectedAvatar.spritesheet.sheetWidth}×
                    {inspectedAvatar.spritesheet.sheetHeight}
                  </span>
                  <span>
                    FRAME {inspectedAvatar.spritesheet.frameWidth}×
                    {inspectedAvatar.spritesheet.frameHeight}
                  </span>
                </div>
              )}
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
                  <button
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
                    className={`rpg-btn min-h-[48px] w-full px-4 py-2.5 font-pixel-title text-xs tracking-wider ${
                      isInspectedEquipped
                        ? 'rpg-btn-emerald opacity-95 cursor-default'
                        : pendingAction === 'equip'
                          ? 'rpg-btn-slate opacity-85 cursor-wait'
                          : 'rpg-btn-gold'
                    }`}
                  >
                    <PixelIcon
                      name={isInspectedEquipped ? 'check' : 'crown'}
                      size={15}
                    />
                    {pendingAction === 'equip'
                      ? 'EQUIPANDO...'
                      : isInspectedEquipped
                        ? 'EQUIPADO EN PARTIDAS'
                        : `EQUIPAR A ${inspectedAvatar.name.toUpperCase()}`}
                  </button>

                  {onQuickPlayClassic && (
                    <button
                      type="button"
                      data-testid="avatar-test-classic-btn"
                      disabled={pendingAction !== 'idle'}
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
                      <PixelIcon name="play" size={14} />
                      PROBAR EN TORRE CLÁSICA
                    </button>
                  )}
                </>
              ) : (
                <>
                  <button
                    type="button"
                    data-testid="avatar-purchase-btn"
                    disabled={
                      !canAffordInspected ||
                      pendingAction !== 'idle' ||
                      !onPurchaseAvatar
                    }
                    aria-busy={pendingAction === 'purchase'}
                    onClick={() => void handlePurchaseInspected()}
                    className={`rpg-btn min-h-[48px] w-full px-4 py-2.5 font-pixel-title text-xs tracking-wider ${
                      pendingAction === 'purchase'
                        ? 'rpg-btn-slate opacity-85 cursor-wait'
                        : canAffordInspected && onPurchaseAvatar
                          ? 'rpg-btn-gold'
                          : 'rpg-btn-slate opacity-80 cursor-not-allowed'
                    }`}
                  >
                    <PixelIcon
                      name={
                        canAffordInspected && onPurchaseAvatar
                          ? 'spark'
                          : 'lock'
                      }
                      size={15}
                    />
                    {pendingAction === 'purchase'
                      ? 'DESBLOQUEANDO...'
                      : isEconomyLoading
                        ? 'SINCRONIZANDO SALDO...'
                        : isEconomyError
                          ? 'COMPRA NO DISPONIBLE'
                          : canAffordInspected
                            ? `DESBLOQUEAR POR ${inspectedView.price} FRAGMENTOS`
                            : `FALTAN ${inspectedView.missingFragments} FRAGMENTOS`}
                  </button>

                  {isEconomyReady && !inspectedView.canPurchase && (
                    <p
                      data-testid="avatar-insufficient-notice"
                      className="text-center font-pixel-body text-xs text-[#F2ACA6] tabular-nums"
                    >
                      Saldo actual: {numericBalance} / {inspectedView.price}{' '}
                      {currencyName} · Te faltan {inspectedView.missingFragments}.
                    </p>
                  )}

                  {isEconomyError && (
                    <p className="text-center font-pixel-body text-xs text-[#F2ACA6]">
                      Las compras permanecen bloqueadas mientras PostgreSQL no responda.
                    </p>
                  )}

                  <p className="text-center font-pixel-body text-xs text-[#9EB2D4]">
                    Avatar bloqueado: puedes probar su animación libremente, pero debes desbloquearlo antes de equiparlo.
                  </p>

                  {onQuickPlayClassic && (
                    <button
                      type="button"
                      data-testid="avatar-test-classic-btn"
                      onClick={onQuickPlayClassic}
                      className="rpg-btn rpg-btn-slate min-h-[44px] w-full px-4 py-2 font-pixel-title text-xs tracking-wider"
                    >
                      <PixelIcon name="play" size={14} />
                      GANAR FRAGMENTOS EN TORRE CLÁSICA
                    </button>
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
