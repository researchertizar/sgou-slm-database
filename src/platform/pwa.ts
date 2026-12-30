/** Service worker registration, safe update handshake, and install state helpers. */
import { signal } from '@preact/signals';

export const swUpdateAvailable = signal(false);
let waitingWorker: ServiceWorker | null = null;
let registrationRef: ServiceWorkerRegistration | null = null;

export function applySwUpdate(): boolean {
  if (!waitingWorker) return false;
  waitingWorker.postMessage({ type: 'SKIP_WAITING' });
  return true;
}

export async function checkSwUpdates(): Promise<{ status: 'available' | 'latest' | 'unsupported' | 'error'; message: string }> {
  if (!('serviceWorker' in navigator)) {
    return { status: 'unsupported', message: 'Offline updates unavailable in this browser' };
  }
  try {
    const reg = registrationRef || (await navigator.serviceWorker.getRegistration());
    if (!reg) return { status: 'latest', message: 'You are on the latest version' };
    await reg.update();
    if (reg.waiting) {
      waitingWorker = reg.waiting;
      swUpdateAvailable.value = true;
      return { status: 'available', message: 'New update ready to apply' };
    }
    return { status: 'latest', message: 'You are on the latest version' };
  } catch {
    return { status: 'error', message: 'Could not check for updates right now' };
  }
}

export async function initServiceWorker(onUpdateReady?: () => void): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  // Never serve stale cached chunks/HTML on localhost dev servers
  if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
    } catch {
      // ignore cleanup failures
    }
    return;
  }
  try {
    const reg = await navigator.serviceWorker.register('/sw.js');
    registrationRef = reg;
    if (reg.waiting && navigator.serviceWorker.controller) {
      waitingWorker = reg.waiting;
      swUpdateAvailable.value = true;
      onUpdateReady?.();
    }
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      if (!nw) return;
      nw.addEventListener('statechange', () => {
        if (nw.state === 'installed' && navigator.serviceWorker.controller) {
          waitingWorker = nw;
          swUpdateAvailable.value = true;
          onUpdateReady?.();
        }
      });
    });
    const hadController = Boolean(navigator.serviceWorker.controller);
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || refreshing) return;
      refreshing = true;
      location.reload();
    });
  } catch {
    // ignore SW registration failure in dev/restricted contexts
  }
}
