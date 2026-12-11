/** Coordinates service-worker update discovery, prompting, activation, and safe reload timing. */
export interface UpdateState {
  supported: boolean;
  available: boolean;
  applying: boolean;
  lastCheckedAt: number | null;
}

export interface UpdateCheckResult {
  status: 'available' | 'current' | 'error' | 'unsupported';
  message: string;
}

export interface PwaUpdateControllerOptions {
  container?: ServiceWorkerContainer | null;
  isProd?: boolean;
  swUrl?: string;
  pollIntervalMs?: number;
  reload?: () => void;
  fetchFn?: typeof fetch;
  onLine?: () => boolean;
}

export interface PwaUpdateController {
  init: () => Promise<void>;
  subscribe: (listener: (state: UpdateState) => void) => () => void;
  getState: () => UpdateState;
  checkForUpdates: () => Promise<UpdateCheckResult>;
  applyUpdate: () => boolean;
}

const VISIBILITY_COOLDOWN_MS = 5 * 60 * 1000;
const INSTALL_WAIT_TIMEOUT_MS = 8000;
const APPLY_FALLBACK_RELOAD_MS = 2000;

/**
 * Coordinates service worker registration, waiting-worker detection, manual/periodic
 * update checks, and single-reload activation via `SKIP_WAITING` + `controllerchange`.
 */
export function createPwaUpdateController(options: PwaUpdateControllerOptions = {}): PwaUpdateController {
  const container =
    options.container !== undefined
      ? options.container
      : typeof navigator !== 'undefined' && 'serviceWorker' in navigator
        ? navigator.serviceWorker
        : null;
  const isProd = options.isProd ?? Boolean(import.meta.env?.PROD);
  const swUrl = options.swUrl ?? '/sw.js';
  const pollIntervalMs = options.pollIntervalMs ?? 30 * 60 * 1000;
  const reload = options.reload ?? (() => window.location.reload());
  const fetchFn =
    options.fetchFn ??
    ((input: RequestInfo | URL, init?: RequestInit) =>
      typeof window !== 'undefined' ? window.fetch(input, init) : fetch(input, init));
  const onLine = options.onLine ?? (() => (typeof navigator === 'undefined' ? true : navigator.onLine));

  let initialized = false;
  let isRefreshing = false;
  let pollId: number | undefined;
  let reg: ServiceWorkerRegistration | null = null;
  let waitingWorker: ServiceWorker | null = null;
  const trackedWorkers = new WeakSet<ServiceWorker>();
  const listeners = new Set<(state: UpdateState) => void>();

  let state: UpdateState = {
    supported: Boolean(container && isProd),
    available: false,
    applying: false,
    lastCheckedAt: null
  };

  function emit(): void {
    const snap = { ...state };
    listeners.forEach((fn) => fn(snap));
  }

  function markAvailable(worker: ServiceWorker | null): void {
    if (!worker || (state.available && waitingWorker === worker)) return;
    waitingWorker = worker;
    state = { ...state, available: true };
    emit();
  }

  function trackInstalling(worker: ServiceWorker | null): void {
    if (!worker || trackedWorkers.has(worker)) return;
    trackedWorkers.add(worker);
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed' && container?.controller) {
        markAvailable(reg?.waiting ?? worker);
      }
    });
  }

  function syncFromRegistration(registration: ServiceWorkerRegistration): void {
    if (registration.waiting) {
      markAvailable(registration.waiting);
    }
    if (registration.installing) {
      trackInstalling(registration.installing);
    }
  }

  function waitForInstalling(worker: ServiceWorker): Promise<void> {
    if (worker.state === 'installed' || worker.state === 'redundant' || worker.state === 'activated') {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const done = () => {
        if (worker.state === 'installed' || worker.state === 'redundant' || worker.state === 'activated') {
          window.clearTimeout(timer);
          resolve();
        }
      };
      const timer = window.setTimeout(resolve, INSTALL_WAIT_TIMEOUT_MS);
      worker.addEventListener('statechange', done);
    });
  }

  function triggerReloadOnce(): void {
    if (isRefreshing) return;
    isRefreshing = true;
    reload();
  }

  async function init(): Promise<void> {
    if (initialized) return;
    initialized = true;

    if (!container || !isProd) {
      state = { ...state, supported: false };
      emit();
      return;
    }

    let hadController = Boolean(container.controller);
    container.addEventListener('controllerchange', () => {
      if (!hadController && !state.applying) {
        hadController = true;
        return;
      }
      triggerReloadOnce();
    });

    try {
      reg = await container.register(swUrl);
      state = { ...state, supported: true };
      syncFromRegistration(reg);
      reg.addEventListener('updatefound', () => {
        if (reg?.installing) trackInstalling(reg.installing);
      });

      if (pollIntervalMs > 0 && typeof window !== 'undefined') {
        pollId = window.setInterval(() => {
          if (onLine()) void reg?.update().catch(() => {});
        }, pollIntervalMs);

        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState !== 'visible' || !onLine()) return;
          if (state.lastCheckedAt != null && Date.now() - state.lastCheckedAt < VISIBILITY_COOLDOWN_MS) return;
          state = { ...state, lastCheckedAt: Date.now() };
          void reg?.update().catch(() => {});
        });
      }
    } catch {
      state = { ...state, supported: false };
      emit();
    }
  }

  async function checkForUpdates(): Promise<UpdateCheckResult> {
    if (waitingWorker || state.available) {
      return { status: 'available', message: 'New version downloaded and ready to install.' };
    }
    if (!onLine()) {
      return { status: 'error', message: 'You are offline. Connect to check for updates.' };
    }
    if (!container || !isProd) {
      return { status: 'unsupported', message: 'Offline worker checks are active in production builds.' };
    }

    try {
      const probe = Date.now();
      await Promise.all([
        fetchFn(`${swUrl}?probe=${probe}`, { cache: 'no-store' }).catch(() => undefined),
        fetchFn(`/manifest.json?probe=${probe}`, { cache: 'no-store' }).catch(() => undefined)
      ]);

      if (!reg) {
        reg = (await container.getRegistration?.()) ?? (await container.register(swUrl));
        syncFromRegistration(reg);
      }

      if (reg && typeof reg.update === 'function') {
        await reg.update();
      }

      if (reg?.waiting) {
        markAvailable(reg.waiting);
        return { status: 'available', message: 'New version downloaded and ready to install.' };
      }

      if (reg?.installing) {
        trackInstalling(reg.installing);
        await waitForInstalling(reg.installing);
        if (reg.waiting || (reg.installing.state === 'installed' && container.controller)) {
          markAvailable(reg.waiting ?? reg.installing);
          return { status: 'available', message: 'New version downloaded and ready to install.' };
        }
      }

      state = { ...state, lastCheckedAt: Date.now() };
      emit();
      return { status: 'current', message: 'You are running the latest version.' };
    } catch {
      return { status: 'error', message: 'Update check failed. Try again in a moment.' };
    }
  }

  function applyUpdate(): boolean {
    const worker = waitingWorker ?? reg?.waiting ?? null;
    if (!worker) return false;
    state = { ...state, applying: true };
    emit();
    worker.postMessage({ type: 'SKIP_WAITING' });
    if (typeof window !== 'undefined') {
      window.clearTimeout(pollId);
      window.setTimeout(triggerReloadOnce, APPLY_FALLBACK_RELOAD_MS);
    }
    return true;
  }

  return {
    init,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getState: () => ({ ...state }),
    checkForUpdates,
    applyUpdate
  };
}
