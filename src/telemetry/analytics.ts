import { getWorkerBase } from '../data/client';

const UID_KEY = 'sgou_telemetry_uid';
const VISITS_KEY = 'sgou_telemetry_visits';
const FLUSH_INTERVAL_MS = 8000;
const BATCH_FLUSH_THRESHOLD = 8;

export interface TelemetryEventRecord {
  t: string;
  ts: number;
  url: string;
  d: Record<string, unknown>;
}

export interface DiagnosticErrorEntry {
  kind: string;
  message: string;
  source?: string;
  route: string;
  ts: number;
}

export interface FeedbackSubmission {
  kind: 'feedback' | 'doc_issue';
  category: string;
  sentiment?: string;
  message: string;
  doc_spec?: string;
  doc_title?: string;
  contact?: string;
  diagnostics?: Record<string, unknown>;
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

export function getTelemetryUserId(): string {
  return identity.uid;
}
const eventQueue: TelemetryEventRecord[] = [];
const recentErrors: DiagnosticErrorEntry[] = [];
let flushTimer: number | undefined;
let contextProvider: () => { appVersion: string; theme: string; wsc: string; route: string } = () => ({
  appVersion: 'v2.0.1',
  theme: 'system',
  wsc: 'compact',
  route: '/'
});
let initialized = false;

function resolveApiEndpoint(apiPath: '/api/telemetry' | '/api/feedback'): string {
  // Prefer same-origin /api/* on Vercel & localhost dev_server so navigator.sendBeacon stays same-origin.
  if (typeof location !== 'undefined') {
    const host = location.hostname;
    if (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.vercel.app')) {
      return apiPath;
    }
  }
  const base = getWorkerBase();
  return base ? `${base}${apiPath}` : apiPath;
}

function resolveZone(el: Element | null): string {
  if (!el) return 'content';
  if (el.closest('#sgReader .rtop, #sgReader .rtools, #sgReader .rsearchbar')) return 'reader_toolbar';
  if (el.closest('#sgReader .selpill')) return 'reader_selpill';
  if (el.closest('#sgReader')) return 'reader_canvas';
  if (el.closest('dialog#sgDialog .qr-card, dialog#sgDialog .amt, dialog#sgDialog #upiPayLink')) return 'support_modal';
  if (el.closest('dialog#sgDialog #rSendBtn, dialog#sgDialog #rt, dialog#sgDialog #rn')) return 'feedback_modal';
  if (el.closest('dialog#sgDialog')) return 'sheet';
  if (el.closest('.desk-top, .mob-top')) return 'header';
  if (el.closest('#navBottom, #navRail')) return 'nav';
  if (el.closest('.feature-banner')) return 'home_hero';
  if (el.closest('#installBanner')) return 'install_banner';
  if (el.closest('.subj-grid, .slm-box, .doc-row')) return 'subject';
  if (el.closest('#sq, #sr, .search-pill')) return 'search';
  if (el.closest('.prog-row, #bl')) return 'browse';
  if (el.closest('#ob, .ob-wrap')) return 'onboarding';
  if (el.closest('.tabs')) return 'library';
  return 'content';
}

function compactSelector(el: Element): string {
  const tag = el.tagName.toLowerCase();
  if (el.id) return `${tag}#${el.id}`;
  const attrs = ['data-act', 'data-nav', 'data-read', 'data-dl', 'data-amt', 'data-aim', 'data-hsem', 'data-tab'];
  for (const attr of attrs) {
    const val = el.getAttribute(attr);
    if (val) return `${tag}[${attr}="${val.slice(0, 32)}"]`;
  }
  const cls = typeof el.className === 'string'
    ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2).join('.')
    : '';
  return cls ? `${tag}.${cls}` : tag;
}

function buildPayload(events: TelemetryEventRecord[], syncUser = 0): string {
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    standalone?: boolean;
    connection?: { effectiveType?: string; downlink?: number; rtt?: number; saveData?: boolean };
  };
  const isPwa =
    Boolean(window.matchMedia?.('(display-mode: standalone)')?.matches) ||
    Boolean(window.matchMedia?.('(display-mode: window-controls-overlay)')?.matches) ||
    Boolean(nav.standalone);
  const ctx = contextProvider();
  const conn = nav.connection;

  return JSON.stringify({
    sid,
    uid: identity.uid,
    is_returning: identity.isReturning,
    visit_count: identity.visitCount,
    sync_user: syncUser,
    is_active: 1,
    profile: {
      touch: 'ontouchstart' in window || navigator.maxTouchPoints > 0,
      screen: `${window.screen?.width || window.innerWidth}x${window.screen?.height || window.innerHeight}`,
      viewport: `${window.innerWidth}x${window.innerHeight}`,
      dpr: window.devicePixelRatio || 1,
      cores: navigator.hardwareConcurrency || null,
      ram_gb: nav.deviceMemory || null,
      pwa: isPwa,
      theme: ctx.theme,
      wsc: ctx.wsc,
      app_version: ctx.appVersion,
      net_type: conn?.effectiveType || 'unknown',
      downlink: typeof conn?.downlink === 'number' ? conn.downlink : null,
      rtt: typeof conn?.rtt === 'number' ? conn.rtt : null,
      save_data: Boolean(conn?.saveData)
    },
    events
  });
}

function postBatch(events: TelemetryEventRecord[], preferBeacon = false, syncUser = 0): void {
  if (!events.length) return;
  try {
    const endpoint = resolveApiEndpoint('/api/telemetry');
    const payload = buildPayload(events, syncUser);
    const isSameOrigin = endpoint.startsWith('/') || endpoint.startsWith(location.origin);

    if (preferBeacon && isSameOrigin && navigator.sendBeacon) {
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

export function flushQueuedTelemetry(preferBeacon = false): void {
  if (!eventQueue.length) return;
  const batch = eventQueue.splice(0, 20);
  const hasMilestone = batch.some((e) => e.t === 'document_download' || e.t === 'reader_page_dwell' || e.t === 'app_boot');
  postBatch(batch, preferBeacon, hasMilestone ? 1 : 0);
}

const URGENT_EVENTS = new Set([
  'app_boot',
  'document_download',
  'zero_search',
  'reader_error',
  'js_error',
  'promise_rejection',
  'asset_error',
  'api_error',
  'feedback_submit',
  'doc_report',
  'partner_inquiry',
  'support_upi_click'
]);

export function trackEvent(eventName: string, meta: Record<string, unknown> = {}): void {
  const evt: TelemetryEventRecord = {
    t: eventName,
    ts: Date.now(),
    url: typeof location !== 'undefined' ? location.pathname + location.search : '/',
    d: meta
  };

  if (URGENT_EVENTS.has(eventName)) {
    const batch = eventQueue.splice(0, 10);
    batch.push(evt);
    postBatch(batch, eventName !== 'app_boot', eventName === 'app_boot' || eventName === 'document_download' ? 1 : 0);
    return;
  }

  eventQueue.push(evt);
  if (eventQueue.length >= BATCH_FLUSH_THRESHOLD) {
    flushQueuedTelemetry(false);
  }
}

export function recordZeroSearch(query: string, level = 'ALL'): void {
  trackEvent('zero_search', { q: query, tab: level });
}

export function pushDiagnosticError(kind: string, message: string, source?: string): void {
  const ctx = contextProvider();
  recentErrors.unshift({
    kind,
    message: message.slice(0, 260),
    ...(source ? { source: source.slice(0, 120) } : {}),
    route: ctx.route,
    ts: Date.now()
  });
  if (recentErrors.length > 10) recentErrors.length = 10;
}

export function getRecentDiagnostics(): Record<string, unknown> {
  const ctx = contextProvider();
  const isPwa =
    typeof window !== 'undefined' &&
    (Boolean(window.matchMedia?.('(display-mode: standalone)')?.matches) ||
      Boolean((navigator as Navigator & { standalone?: boolean }).standalone));
  return {
    app_version: ctx.appVersion,
    route: ctx.route,
    theme: ctx.theme,
    wsc: ctx.wsc,
    pwa: isPwa,
    online: typeof navigator !== 'undefined' ? navigator.onLine : true,
    viewport: typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : 'unknown',
    recent_errors: recentErrors.slice(0, 5)
  };
}

export async function submitFeedback(sub: FeedbackSubmission): Promise<{ ok: boolean; id?: number | string }> {
  const endpoint = resolveApiEndpoint('/api/feedback');
  const isSameOrigin = endpoint.startsWith('/') || endpoint.startsWith(location.origin);
  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      credentials: isSameOrigin ? 'same-origin' : 'omit',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sid,
        uid: identity.uid,
        ...sub
      })
    });
    if (!resp.ok) return { ok: false };
    const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; id?: number | string };
    return { ok: Boolean(data.ok), id: data.id };
  } catch {
    return { ok: false };
  }
}

export function initAnalyticsCollectors(
  getContext: () => { appVersion: string; theme: string; wsc: string; route: string }
): void {
  contextProvider = getContext;
  if (initialized || typeof window === 'undefined' || typeof document === 'undefined') return;
  initialized = true;

  window.clearInterval(flushTimer);
  flushTimer = window.setInterval(() => flushQueuedTelemetry(false), FLUSH_INTERVAL_MS);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushQueuedTelemetry(true);
  });
  window.addEventListener('pagehide', () => flushQueuedTelemetry(true));

  // Delegated UI interaction, Rage-click & Dead-click sensors
  let clickBurst: { x: number; y: number; ts: number; sel: string; text: string }[] = [];
  document.addEventListener(
    'click',
    (e) => {
      const target = e.target as Element | null;
      if (!target) return;
      const interactive = target.closest(
        'button, a, [role="button"], [role="tab"], [role="radio"], [data-act], [data-nav], [data-read], [data-dl], input, select, summary'
      );
      const zone = resolveZone(target);
      const vw = Math.max(1, window.innerWidth);
      const vh = Math.max(1, window.innerHeight);
      const xPct = Math.round((e.clientX / vw) * 100);
      const yPct = Math.round((e.clientY / vh) * 100);

      const node = interactive || target;
      const sel = compactSelector(node);
      const text = (node.textContent || node.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 48);

      const now = Date.now();
      clickBurst = clickBurst.filter((c) => now - c.ts < 650 && Math.hypot(c.x - e.clientX, c.y - e.clientY) <= 28);
      clickBurst.push({ x: e.clientX, y: e.clientY, ts: now, sel, text });

      if (clickBurst.length >= 3) {
        trackEvent('rage_click', { selector: sel, text, zone, count: clickBurst.length, x_pct: xPct, y_pct: yPct });
        clickBurst = [];
        return;
      }

      if (!interactive) {
        const selectablePdf = target.closest('.textLayer, canvas, input, textarea');
        if (!selectablePdf && target.closest('.app-root, #sgDialog, #sgReader')) {
          trackEvent('dead_click', { tag: node.tagName.toLowerCase(), selector: sel, text, zone, x_pct: xPct, y_pct: yPct });
        }
        return;
      }

      trackEvent('ui_click', { selector: sel, text, zone, x_pct: xPct, y_pct: yPct });
    },
    { capture: true, passive: true }
  );

  // Global stability, resource & crash sensors
  window.addEventListener('error', (ev) => {
    const targetEl = ev.target;
    if (targetEl && targetEl !== window && targetEl instanceof HTMLElement) {
      const tag = targetEl.tagName.toLowerCase();
      if (tag === 'script' || tag === 'img' || tag === 'link') {
        const src = (targetEl as HTMLScriptElement).src || (targetEl as HTMLLinkElement).href || '';
        const msg = `Failed to load <${tag}> ${src}`.trim();
        pushDiagnosticError('asset_error', msg, src);
        trackEvent('asset_error', {
          tag,
          src: src.slice(0, 180),
          route: contextProvider().route
        });
      }
      return;
    }
    const msg = ev.message || 'Script error';
    pushDiagnosticError('js_error', msg, ev.filename ? `${ev.filename}:${ev.lineno}` : undefined);
    trackEvent('js_error', {
      message: msg.slice(0, 180),
      source: ev.filename ? `${ev.filename}:${ev.lineno}:${ev.colno}` : '',
      route: contextProvider().route
    });
  }, true);

  window.addEventListener('unhandledrejection', (ev) => {
    const reason = ev.reason instanceof Error ? ev.reason.message : String(ev.reason || 'Unhandled rejection');
    pushDiagnosticError('promise_rejection', reason);
    trackEvent('promise_rejection', {
      message: reason.slice(0, 180),
      route: contextProvider().route
    });
  });

  // Web Vitals (LCP, FCP, CLS) & UI Main-Thread Lag (Long Tasks >= 120ms)
  if ('PerformanceObserver' in window) {
    try {
      let lastLagReport = 0;
      let lagReports = 0;
      try {
        const lagObs = new PerformanceObserver((list) => {
          const now = Date.now();
          for (const entry of list.getEntries()) {
            if (entry.duration >= 120 && lagReports < 10 && now - lastLagReport >= 5000) {
              lastLagReport = now;
              lagReports++;
              trackEvent('ui_lag', {
                duration_ms: Math.round(entry.duration),
                route: contextProvider().route
              });
            }
          }
        });
        lagObs.observe({ type: 'longtask', buffered: false });
      } catch {
        // longtask observer unsupported on some browsers (e.g., iOS Safari)
      }

      let clsTotal = 0;
      const clsObs = new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as Array<PerformanceEntry & { value?: number; hadRecentInput?: boolean }>) {
          if (!entry.hadRecentInput && typeof entry.value === 'number') clsTotal += entry.value;
        }
      });
      clsObs.observe({ type: 'layout-shift', buffered: true });

      let lcpMs = 0;
      const lcpObs = new PerformanceObserver((list) => {
        const entries = list.getEntries();
        const last = entries[entries.length - 1];
        if (last) lcpMs = Math.round(last.startTime);
      });
      lcpObs.observe({ type: 'largest-contentful-paint', buffered: true });

      const fcpObs = new PerformanceObserver((list) => {
        const fcp = list.getEntriesByName('first-contentful-paint')[0];
        if (fcp) trackEvent('web_vital', { metric: 'FCP', value: Math.round(fcp.startTime) });
      });
      fcpObs.observe({ type: 'paint', buffered: true });

      let sentVitals = false;
      const flushVitals = () => {
        if (sentVitals) return;
        sentVitals = true;
        if (lcpMs > 0) trackEvent('web_vital', { metric: 'LCP', value: lcpMs });
        if (clsTotal > 0) trackEvent('web_vital', { metric: 'CLS', value: Math.round(clsTotal * 1000) / 1000 });
        flushQueuedTelemetry(true);
      };
      window.addEventListener('pagehide', flushVitals, { once: true });
    } catch {
      // ignore unsupported PerformanceObserver entries
    }
  }
}
