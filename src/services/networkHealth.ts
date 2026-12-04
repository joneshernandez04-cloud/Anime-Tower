/* ============================================================================
   RESILIENT NETWORK STATE, EXPONENTIAL BACKOFF RETRY & AUTOMATIC RECONNECTION
   Ensures uninterrupted gameplay even across temporary network dropouts or
   transient backend hiccups by probing /api/health automatically.
   ============================================================================ */

interface NetworkState {
  degradedUntil: number;
  consecutiveFailures: number;
  reconnectTimerId: ReturnType<typeof setTimeout> | null;
  probeInFlight: boolean;
}

const networkState: NetworkState = {
  degradedUntil: 0,
  consecutiveFailures: 0,
  reconnectTimerId: null,
  probeInFlight: false,
};

const MAX_RECONNECT_BACKOFF_MS = 30_000;
const BASE_RECONNECT_BACKOFF_MS = 3_000;

export function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

export function isNetworkDegraded(): boolean {
  if (isBrowserOffline()) return true;
  return Date.now() < networkState.degradedUntil;
}

export function markNetworkHealthy(): void {
  networkState.consecutiveFailures = 0;
  networkState.degradedUntil = 0;
  if (networkState.reconnectTimerId !== null) {
    clearTimeout(networkState.reconnectTimerId);
    networkState.reconnectTimerId = null;
  }
}

export function resetApiNetworkStateForTests(): void {
  markNetworkHealthy();
  networkState.probeInFlight = false;
}

export function scheduleHealthProbe(): void {
  if (
    typeof window === 'undefined' ||
    networkState.reconnectTimerId !== null ||
    networkState.probeInFlight
  ) {
    return;
  }

  const delayMs = Math.min(
    MAX_RECONNECT_BACKOFF_MS,
    BASE_RECONNECT_BACKOFF_MS * Math.pow(2, Math.max(0, networkState.consecutiveFailures - 1))
  );

  networkState.reconnectTimerId = setTimeout(() => {
    networkState.reconnectTimerId = null;
    void probeBackendHealth();
  }, delayMs);
}

export function markNetworkFailure(): void {
  networkState.consecutiveFailures = Math.min(
    networkState.consecutiveFailures + 1,
    6
  );
  // Short circuit-breaker window so subsequent floors fall back instantly
  // instead of stalling the 30-second countdown timer.
  const cooldownMs = Math.min(
    MAX_RECONNECT_BACKOFF_MS,
    BASE_RECONNECT_BACKOFF_MS * Math.pow(2, networkState.consecutiveFailures - 1)
  );
  networkState.degradedUntil = Date.now() + cooldownMs;
  scheduleHealthProbe();
}

export async function probeBackendHealth(): Promise<boolean> {
  if (isBrowserOffline() || networkState.probeInFlight) {
    return false;
  }
  networkState.probeInFlight = true;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 4000);

  try {
    const res = await fetch('/api/health', {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    if (res.ok) {
      markNetworkHealthy();
      return true;
    }
    scheduleHealthProbe();
    return false;
  } catch {
    clearTimeout(timeoutId);
    scheduleHealthProbe();
    return false;
  } finally {
    networkState.probeInFlight = false;
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    networkState.degradedUntil = 0;
    void probeBackendHealth();
  });
  window.addEventListener('offline', () => {
    networkState.degradedUntil = Date.now() + MAX_RECONNECT_BACKOFF_MS;
  });
}
