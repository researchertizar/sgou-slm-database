/** Lightweight privacy-first telemetry bridge compatible with existing Cloudflare Worker & dev_server APIs. */
import { getWorkerBase } from '../core/security';

const SAFE_EVENTS = new Set([
  'api_error', 'app_boot', 'asset_error', 'dead_click', 'doc_report', 'document_download', 'feedback_submit',
  'js_error', 'not_found_hit', 'partner_inquiry', 'pdf_slow_load', 'programme_open', 'promise_rejection',
  'rage_click', 'reader_bookmark_toggle', 'reader_comfort_change', 'reader_doc_switch', 'reader_download',
  'reader_error', 'reader_load', 'reader_open', 'reader_page_dwell', 'reader_pdf_search', 'reader_selection_action',
  'reader_zoom', 'route_view', 'search', 'subject_open', 'support_copy_upi', 'support_qr_download',
  'support_upi_click', 'theme_change', 'ui_lag', 'web_vital', 'zero_search', 'other'
]);

const sid = `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
let optedOut = false;

function endpoint(apiPath: '/api/telemetry' | '/api/feedback'): string | null {
  if (typeof location !== 'undefined') {
    const h = location.hostname;
    const isLocal = h === 'localhost' || h === '127.0.0.1';
    // Static Vite dev/preview servers do not mount /api/telemetry; skip to avoid 404 console spam.
    if (isLocal && (location.port === '4173' || location.port === '5173')) return null;
    if (isLocal || h.endsWith('.vercel.app')) return apiPath;
  }
  const base = getWorkerBase();
  return base ? `${base}${apiPath}` : apiPath;
}

export function setTelemetryOptOut(off: boolean): void {
  optedOut = off;
}

export function trackEvent(eventType: string, details: Record<string, unknown> = {}): void {
  if (!SAFE_EVENTS.has(eventType) || typeof fetch === 'undefined') return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  const target = endpoint('/api/telemetry');
  if (!target) return;
  const route = typeof location !== 'undefined' ? location.pathname : '/';
  const payload = optedOut
    ? {
        aggregate_only: true,
        aggregates: [{ event_type: eventType, route_category: route.startsWith('/course') ? 'course' : route.startsWith('/programme') ? 'programme' : route.startsWith('/desk') ? 'library' : route.startsWith('/explore') ? 'browse' : route.startsWith('/search') ? 'search' : route.startsWith('/reader') ? 'reader' : route.startsWith('/settings') ? 'settings' : 'home', count: 1 }]
      }
    : {
        sid,
        sync_session: 1,
        events: [{ t: eventType, ts: Date.now(), url: route, d: details }]
      };

  try {
    void fetch(target, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true
    }).catch(() => {});
  } catch {
    // ignore
  }
}

export interface FeedbackPayload {
  kind: 'feedback' | 'doc_issue' | 'font_issue';
  category: string;
  sentiment?: string;
  message: string;
  doc_spec?: string;
  doc_title?: string;
  contact?: string;
  diagnostics?: Record<string, unknown>;
}

export async function submitFeedback(payload: FeedbackPayload): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  const target = endpoint('/api/feedback');
  if (!target) return false;
  try {
    const res = await fetch(target, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sid: optedOut ? null : sid,
        kind: payload.kind === 'doc_issue' || payload.kind === 'font_issue' ? 'doc_issue' : 'feedback',
        category: payload.category,
        sentiment: payload.sentiment || null,
        message: payload.message,
        doc_spec: payload.doc_spec || null,
        doc_title: payload.doc_title || null,
        contact: payload.contact || null,
        diagnostics: payload.diagnostics || null
      })
    });
    return res.ok;
  } catch {
    return false;
  }
}
