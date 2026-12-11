/** Privacy boundary for client telemetry: event allowlisting, metadata minimization, opt-out aggregation, and bounded batching. */
import { getWorkerBase } from '../data/client';

declare const __APP_VERSION__: string | undefined;

const FLUSH_INTERVAL_MS = 15000;
const BATCH_FLUSH_THRESHOLD = 10;
const SESSION_HEARTBEAT_MS = 60000;
const MAX_PAYLOAD_BYTES = 32 * 1024;
const SAFE_EVENT_TYPES = new Set([
  'api_error', 'app_boot', 'asset_error', 'dead_click', 'doc_report', 'document_download', 'feedback_submit',
  'js_error', 'not_found_hit', 'partner_inquiry', 'pdf_slow_load', 'programme_open', 'promise_rejection',
  'rage_click', 'reader_bookmark_toggle', 'reader_comfort_change', 'reader_doc_switch', 'reader_download',
  'reader_error', 'reader_load', 'reader_open', 'reader_page_dwell', 'reader_pdf_search', 'reader_selection_action',
  'reader_zoom', 'route_view', 'search', 'subject_open', 'support_copy_upi', 'support_qr_download', 'support_upi_click', 'theme_change', 'ui_attention_summary',
  'ui_lag', 'web_vital', 'zero_search', 'other'
]);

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

const sid = `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
let legacyTelemetryUid = '';
try {
  legacyTelemetryUid = localStorage.getItem('sgou_telemetry_uid') || '';
  localStorage.removeItem('sgou_telemetry_uid');
  localStorage.removeItem('sgou_telemetry_visits');
} catch { /* storage can be unavailable in private browsing */ }

export function getTelemetryUserId(): string {
  // Kept for compatibility with older callers; SGOU Scholar no longer assigns persistent IDs.
  return '';
}
const eventQueue: TelemetryEventRecord[] = [];
const pendingDetailedPosts = new Set<Promise<void>>();
const optedOutAggregates = new Map<string, number>();
const recentErrors: DiagnosticErrorEntry[] = [];
const recentBreadcrumbs: Array<{ t: string; ts: number; target?: string }> = [];
const uiClickAgg = new Map<string, { selector: string; zone: string; text: string; count: number; xSum: number; ySum: number }>();
let flushTimer: number | undefined;
let lastSessionSyncAt = 0;
let contextProvider: () => { appVersion: string; theme: string; wsc: string; route: string } = () => ({
  appVersion: typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'v2.0.2',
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

function buildPayload(events: TelemetryEventRecord[], syncUser = 0, syncSession = 1): string {
  const ctx = contextProvider();
  const payload = JSON.stringify({ sid, sync_user: 0, sync_session: syncSession, is_active: 1,
    profile: { theme: ctx.theme, app_version: ctx.appVersion, wsc: ctx.wsc }, events });
  return payload.length <= MAX_PAYLOAD_BYTES ? payload : JSON.stringify({ sid, sync_user: 0, sync_session: 0, is_active: 0, events: events.slice(0, 4) });
}

export function isTelemetryOptedOut(): boolean {
  try {
    const raw = localStorage.getItem('sgou-st-telemetryOptOut');
    return Boolean(raw && JSON.parse(raw) === true);
  } catch {
    return false;
  }
}

export function setTelemetryOptOutFlag(off: boolean): void {
  if (off) {
    eventQueue.length = 0;
    uiClickAgg.clear();
    const uidToForget = legacyTelemetryUid;
    legacyTelemetryUid = '';
    try {
      const endpoint = resolveApiEndpoint('/api/telemetry');
      void Promise.allSettled(Array.from(pendingDetailedPosts)).then(() => fetch(endpoint, {
        method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, keepalive: true,
        body: JSON.stringify({ forget_session: true, sid, legacy_uid: uidToForget })
      })).catch(() => {});
    } catch { /* the server's 14-day retention still bounds existing flow data */ }
  }
}

function postOptOutAggregates(): void {
  if (!optedOutAggregates.size) return;
  const aggregates = Array.from(optedOutAggregates.entries()).slice(0, 24).map(([key, count]) => {
    const [event_type, route_category] = key.split('|');
    return { event_type, route_category, count: Math.min(100, count) };
  });
  optedOutAggregates.clear();
  try {
    const endpoint = resolveApiEndpoint('/api/telemetry');
    const payload = JSON.stringify({ aggregate_only: true, aggregates });
    void fetch(endpoint, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, keepalive: true, body: payload }).catch(() => {});
  } catch { /* optional unlinked aggregate measurement */ }
}

const SAFE_META_KEYS = new Set(['kind', 'ok', 'status', 'stage', 'route_category', 'resource_category', 'count', 'hits', 'page', 'total', 'duration_ms', 'lcp', 'inp', 'cls', 'rating', 'method', 'mode', 'action', 'scale', 'matches', 'selector', 'zone', 'sem', 'lv', 'app_version', 'amount']);
const SAFE_STRING_VALUES: Record<string, Set<string>> = {
  kind: new Set(['book', 'paper', 'feedback', 'doc_issue']),
  status: new Set(['success', 'error', 'offline', 'online', 'ok', 'failed', 'loaded']),
  stage: new Set(['reader', 'catalogue_boot', 'download', 'search', 'navigation']),
  resource_category: new Set(['book', 'paper', 'course', 'programme']),
  rating: new Set(['good', 'needs-improvement', 'poor']),
  method: new Set(['button', 'keyboard', 'pinch', 'wheel']),
  mode: new Set(['normal', 'sepia', 'dark', 'contrast', 'english', 'malayalam', 'questions', 'revision']),
  action: new Set(['dismiss', 'resume', 'read', 'download', 'share', 'highlight', 'bookmark', 'search']),
  zone: new Set(['content', 'reader_toolbar', 'reader_selpill', 'reader_canvas', 'support_modal', 'feedback_modal', 'sheet', 'header', 'nav', 'home_hero', 'install_banner', 'subject', 'search', 'browse', 'onboarding', 'library']),
  lv: new Set(['FYUG', 'UG', 'PG'])
};

function routeCategory(path: string): string {
  if (path.startsWith('/programme/')) return 'programme';
  if (path.startsWith('/course/') || path.startsWith('/subject/')) return 'course';
  if (path.startsWith('/reader')) return 'reader';
  if (path.startsWith('/search')) return 'search';
  if (path.startsWith('/library')) return 'library';
  if (path.startsWith('/browse')) return 'browse';
  if (path === '/me') return 'settings';
  return 'home';
}

export function sanitizeTelemetryEvent(event: TelemetryEventRecord): TelemetryEventRecord {
  // Treat the incoming event as untrusted: retain allowlisted, bounded fields and replace its URL with a coarse route.
  const pathname = (event.url || '/').split(/[?#]/, 1)[0] || '/';
  const safe: Record<string, unknown> = { route_category: routeCategory(pathname) };
  const rawItems = event.d?.items;
  if (event.t === 'ui_attention_summary' && Array.isArray(rawItems)) {
    safe.items = rawItems.slice(0, 12).flatMap((item) => {
      if (!item || typeof item !== 'object') return [];
      const selector = String((item as Record<string, unknown>).selector || '').slice(0, 48);
      if (!/^[a-z0-9#._:\[\]=" -]{1,48}$/i.test(selector)) return [];
      const count = Number((item as Record<string, unknown>).count);
      const x = Number((item as Record<string, unknown>).avg_x_pct);
      const y = Number((item as Record<string, unknown>).avg_y_pct);
      return [{ selector, zone: SAFE_STRING_VALUES.zone?.has(String((item as Record<string, unknown>).zone)) ? String((item as Record<string, unknown>).zone) : 'content', count: Math.max(1, Math.min(1000, Math.floor(Number.isFinite(count) ? count : 1))), avg_x_pct: Math.max(0, Math.min(100, Math.round(Number.isFinite(x) ? x : 50))), avg_y_pct: Math.max(0, Math.min(100, Math.round(Number.isFinite(y) ? y : 50))) }];
    });
  }
  for (const [key, raw] of Object.entries(event.d || {}).slice(0, 24)) {
    if (!SAFE_META_KEYS.has(key) || key === 'route_category' || raw == null) continue;
    if (key === 'amount' && !event.t.startsWith('support_')) continue;
    if (typeof raw === 'boolean') safe[key] = raw;
    else if (typeof raw === 'number' && Number.isFinite(raw)) safe[key] = key === 'amount' ? Math.max(0, Math.min(10000, Math.round(raw))) : Math.max(-1_000_000, Math.min(1_000_000, raw));
    else if (typeof raw === 'string') {
      const clean = raw.replace(/[\r\n\u0000-\u001f]/g, '').slice(0, 48);
      const valid = key === 'selector' ? /^[a-z0-9#._:\[\]=" -]{1,48}$/i.test(clean)
        : key === 'app_version' ? /^v?\d+\.\d+\.\d+$/.test(clean)
          : key === 'sem' ? /^\d{1,2}$/.test(clean)
            : Boolean(SAFE_STRING_VALUES[key]?.has(clean));
      if (valid) safe[key] = clean;
    }
  }
  return { t: SAFE_EVENT_TYPES.has(event.t) ? event.t : 'other', ts: Math.floor((Number.isFinite(event.ts) ? event.ts : Date.now()) / 60000) * 60000, url: `/${routeCategory(pathname)}`, d: safe };
}

function postBatch(events: TelemetryEventRecord[], preferBeacon = false, syncUser = 0): void {
  if (!events.length || isTelemetryOptedOut()) return;
  try {
    const endpoint = resolveApiEndpoint('/api/telemetry');
    const now = Date.now();
    const hasProblem = events.some((e) => PROBLEM_EVENTS.has(e.t));
    const syncSession = syncUser === 1 || lastSessionSyncAt === 0 || now - lastSessionSyncAt >= SESSION_HEARTBEAT_MS || hasProblem ? 1 : 0;
    if (syncSession) lastSessionSyncAt = now;

    const payload = buildPayload(events.map(sanitizeTelemetryEvent), 0, syncSession);
    const isSameOrigin = endpoint.startsWith('/') || endpoint.startsWith(location.origin);

    if (preferBeacon && isSameOrigin && navigator.sendBeacon) {
      const ok = navigator.sendBeacon(endpoint, new Blob([payload], { type: 'application/json' }));
      if (ok) return;
    }
    const request = fetch(endpoint, {
      method: 'POST',
      credentials: isSameOrigin ? 'same-origin' : 'omit',
      headers: { 'Content-Type': isSameOrigin ? 'application/json' : 'text/plain;charset=UTF-8' },
      keepalive: true,
      body: payload
    }).then(() => {}).catch(() => {});
    pendingDetailedPosts.add(request);
    void request.finally(() => pendingDetailedPosts.delete(request));
  } catch {
    // non-fatal telemetry failure
  }
}

function appendUiSummaryEvent(): void {
  if (!uiClickAgg.size) return;
  const items = Array.from(uiClickAgg.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 12)
    .map((x) => ({
      selector: x.selector,
      zone: x.zone,
      text: x.text,
      count: x.count,
      avg_x_pct: Math.round(x.xSum / x.count),
      avg_y_pct: Math.round(x.ySum / x.count)
    }));
  uiClickAgg.clear();
  if (!items.length) return;
  eventQueue.push({
    t: 'ui_attention_summary',
    ts: Date.now(),
    url: typeof location !== 'undefined' ? location.pathname + location.search : '/',
    d: { items }
  });
}

export function flushQueuedTelemetry(preferBeacon = false): void {
  postOptOutAggregates();
  if (isTelemetryOptedOut()) {
    return;
  }
  if (preferBeacon) appendUiSummaryEvent();
  if (!eventQueue.length) return;
  const batch = eventQueue.splice(0, 10);
  const hasMilestone = batch.some((e) => e.t === 'document_download' || e.t === 'reader_page_dwell' || e.t === 'app_boot' || e.t === 'reader_load');
  postBatch(batch, preferBeacon, hasMilestone ? 1 : 0);
}

const PROBLEM_EVENTS = new Set([
  'rage_click',
  'dead_click',
  'ui_lag',
  'pdf_slow_load',
  'reader_error',
  'js_error',
  'promise_rejection',
  'asset_error',
  'api_error',
  'not_found_hit'
]);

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

export function recordLocalBreadcrumb(actionName: string, target?: string): void {
  recentBreadcrumbs.push({
    t: actionName,
    ts: Date.now()
  });
  if (recentBreadcrumbs.length > 20) {
    recentBreadcrumbs.splice(0, recentBreadcrumbs.length - 20);
  }
}

export function trackEvent(eventName: string, meta: Record<string, unknown> = {}): void {
  // Hear everything in local breadcrumbs first (zero network/D1 cost)
  recordLocalBreadcrumb(eventName);
  const event = sanitizeTelemetryEvent({
    t: eventName,
    ts: Date.now(),
    url: typeof location !== 'undefined' ? location.pathname : '/',
    d: meta
  });
  if (isTelemetryOptedOut()) {
    const key = `${event.t}|${String(event.d.route_category || 'home')}`;
    optedOutAggregates.set(key, Math.min(100, (optedOutAggregates.get(key) ?? 0) + 1));
    return;
  }

  const enrichedMeta: Record<string, unknown> = PROBLEM_EVENTS.has(eventName)
    ? { ...meta, breadcrumbs: recentBreadcrumbs.slice(-8) }
    : meta;

  const evt = sanitizeTelemetryEvent({ ...event, d: enrichedMeta });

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
  // Query contents and exact length are omitted; retain only the selected search scope.
  trackEvent('zero_search', { kind: level });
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
    route: routeCategory(ctx.route),
    theme: ctx.theme,
    wsc: ctx.wsc,
    pwa: isPwa,
    online: typeof navigator !== 'undefined' ? navigator.onLine : true,
    viewport: typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : 'unknown',
    recent_errors: recentErrors.slice(0, 5),
    recent_breadcrumbs: recentBreadcrumbs.slice(-8)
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

      // Keep every tap in local breadcrumbs & aggregate clicks in-memory instead of spamming raw ui_click writes
      recordLocalBreadcrumb('ui_click', `${zone}:${sel}`);
      const aggKey = `${zone}|${sel}`;
      const curAgg = uiClickAgg.get(aggKey);
      if (curAgg) {
        curAgg.count++;
        curAgg.xSum += xPct;
        curAgg.ySum += yPct;
      } else if (uiClickAgg.size < 40) {
        uiClickAgg.set(aggKey, { selector: sel, zone, text, count: 1, xSum: xPct, ySum: yPct });
      }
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

      let fcpMs = 0;
      const fcpObs = new PerformanceObserver((list) => {
        const fcp = list.getEntriesByName('first-contentful-paint')[0];
        if (fcp) fcpMs = Math.round(fcp.startTime);
      });
      fcpObs.observe({ type: 'paint', buffered: true });

      let sentVitals = false;
      const flushVitals = () => {
        if (sentVitals) return;
        sentVitals = true;
        if (fcpMs > 0 || lcpMs > 0 || clsTotal > 0) {
          trackEvent('web_vital', {
            ...(fcpMs > 0 ? { fcp_ms: fcpMs } : {}),
            ...(lcpMs > 0 ? { lcp_ms: lcpMs } : {}),
            ...(clsTotal > 0 ? { cls: Math.round(clsTotal * 1000) / 1000 } : {})
          });
        }
        flushQueuedTelemetry(true);
      };
      window.addEventListener('pagehide', flushVitals, { once: true });
    } catch {
      // ignore unsupported PerformanceObserver entries
    }
  }
}
