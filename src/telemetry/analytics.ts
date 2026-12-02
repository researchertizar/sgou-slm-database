import { getWorkerBase } from '../data/client';

const UID_KEY = 'sgou_telemetry_uid';
const VISITS_KEY = 'sgou_telemetry_visits';

function resolveTelemetryEndpoint(): string {
  const base = getWorkerBase();
  return base ? `${base}/api/telemetry` : '/api/telemetry';
}

function getOrCreateUid(): { uid: string; isReturning: number; visitCount: number } {
  try {
    const existing = localStorage.getItem(UID_KEY);
    const prevVisits = Number(localStorage.getItem(VISITS_KEY) || '0');
    const isReturning = existing ? 1 : 0;
    const uid = existing || `u_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
    const visitCount = prevVisits + 1;
    localStorage.setItem(UID_KEY, uid);
    localStorage.setItem(VISITS_KEY, String(visitCount));
    return { uid, isReturning, visitCount };
  } catch {
    return { uid: `u_anon_${Date.now().toString(36)}`, isReturning: 0, visitCount: 1 };
  }
}

const sid = `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
const identity = getOrCreateUid();

function flushEvents(events: { t: string; ts: number; url: string; d: Record<string, unknown> }[]): void {
  try {
    const endpoint = resolveTelemetryEndpoint();
    const nav = navigator as Navigator & { deviceMemory?: number };
    const payload = JSON.stringify({
      sid,
      uid: identity.uid,
      is_returning: identity.isReturning,
      visit_count: identity.visitCount,
      is_active: 1,
      profile: {
        touch: 'ontouchstart' in window || navigator.maxTouchPoints > 0,
        screen: `${window.screen?.width || window.innerWidth}x${window.screen?.height || window.innerHeight}`,
        viewport: `${window.innerWidth}x${window.innerHeight}`,
        dpr: window.devicePixelRatio || 1,
        cores: navigator.hardwareConcurrency || null,
        ram_gb: nav.deviceMemory || null
      },
      events
    });

    const isSameOrigin = endpoint.startsWith('/') || endpoint.startsWith(location.origin);
    if (isSameOrigin && navigator.sendBeacon) {
      const ok = navigator.sendBeacon(endpoint, new Blob([payload], { type: 'application/json' }));
      if (ok) return;
    }
    void fetch(endpoint, {
      method: 'POST',
      credentials: isSameOrigin ? 'same-origin' : 'omit',
      headers: { 'Content-Type': isSameOrigin ? 'application/json' : 'text/plain;charset=UTF-8' },
      keepalive: true,
      body: payload
    }).catch(() => {});
  } catch {
    // non-fatal telemetry failure
  }
}

export function trackEvent(eventName: string, meta: Record<string, unknown> = {}): void {
  flushEvents([
    {
      t: eventName,
      ts: Date.now(),
      url: location.pathname + location.search,
      d: meta
    }
  ]);
}

export function recordZeroSearch(query: string, level = 'ALL'): void {
  flushEvents([
    {
      t: 'zero_search',
      ts: Date.now(),
      url: location.pathname + location.search,
      d: { q: query, tab: level }
    }
  ]);
}
