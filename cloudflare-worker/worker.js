// ============================================================================
// SGOU Academic Database — Cloudflare Worker (Zero-Cost Edge Gateway)
// 1. PDF Streaming & Download Proxy (Supports Range requests & CloudFront streaming)
// 2. High-Precision UX Telemetry Ingestion (/api/telemetry -> Cloudflare D1)
// 3. Analytics Dashboard Query API (/api/analytics/query -> D1 SQLite)
// - 100% Free Forever: 100,000 req/day, 5M reads/day, 10GB storage, 0 bandwidth cost.
// ============================================================================

const ALLOWED_HOSTS = new Set([
  'd198y4z1gpgoxg.cloudfront.net',
  'sgou.ac.in',
  'www.sgou.ac.in'
]);

const ALLOWED_ORIGINS = new Set([
  'https://sgou-slm-database.vercel.app',
  'https://sgou-database.vercel.app',
  'https://sgou.ac.in',
  'https://www.sgou.ac.in'
]);
const SAFE_TELEMETRY_EVENTS = new Set(['api_error', 'app_boot', 'asset_error', 'dead_click', 'doc_report', 'document_download', 'feedback_submit', 'js_error', 'not_found_hit', 'partner_inquiry', 'pdf_slow_load', 'programme_open', 'promise_rejection', 'rage_click', 'reader_bookmark_toggle', 'reader_comfort_change', 'reader_doc_switch', 'reader_download', 'reader_error', 'reader_load', 'reader_open', 'reader_page_dwell', 'reader_pdf_search', 'reader_selection_action', 'reader_zoom', 'route_view', 'search', 'subject_open', 'support_copy_upi', 'support_qr_download', 'support_upi_click', 'theme_change', 'ui_attention_summary', 'ui_lag', 'web_vital', 'zero_search', 'other']);
function telemetryRouteCategory(path) {
  if (path.startsWith('/programme/')) return 'programme';
  if (path.startsWith('/course/') || path.startsWith('/subject/')) return 'course';
  if (path.startsWith('/reader')) return 'reader';
  if (path.startsWith('/search')) return 'search';
  if (path.startsWith('/library')) return 'library';
  if (path.startsWith('/browse')) return 'browse';
  if (path === '/me') return 'settings';
  return 'home';
}
function sanitizeTelemetryDetails(raw, routeCategory, eventType) {
  const allowed = new Set(['kind', 'ok', 'status', 'stage', 'resource_category', 'count', 'hits', 'page', 'total', 'duration_ms', 'lcp', 'inp', 'cls', 'rating', 'method', 'mode', 'action', 'scale', 'matches', 'selector', 'zone', 'sem', 'lv', 'app_version', 'amount']);
  const enums = { kind: ['book', 'paper', 'feedback', 'doc_issue'], status: ['success', 'error', 'offline', 'online', 'ok', 'failed', 'loaded'], stage: ['reader', 'catalogue_boot', 'download', 'search', 'navigation'], resource_category: ['book', 'paper', 'course', 'programme'], rating: ['good', 'needs-improvement', 'poor'], method: ['button', 'keyboard', 'pinch', 'wheel'], mode: ['normal', 'sepia', 'dark', 'contrast', 'english', 'malayalam', 'questions', 'revision'], action: ['dismiss', 'resume', 'read', 'download', 'share', 'highlight', 'bookmark', 'search'], zone: ['content', 'reader_toolbar', 'reader_selpill', 'reader_canvas', 'support_modal', 'feedback_modal', 'sheet', 'header', 'nav', 'home_hero', 'install_banner', 'subject', 'search', 'browse', 'onboarding', 'library'], lv: ['FYUG', 'UG', 'PG'] };
  const clean = { route_category: routeCategory };
  if (eventType === 'ui_attention_summary' && Array.isArray(raw?.items)) {
    clean.items = raw.items.slice(0, 12).flatMap(item => {
      if (!item || typeof item !== 'object') return [];
      const selector = String(item.selector || '').slice(0, 48);
      if (!/^[a-z0-9#._:\[\]=" -]{1,48}$/i.test(selector)) return [];
      const bounded = (value, fallback) => Number.isFinite(Number(value)) ? Math.max(0, Math.min(100, Math.round(Number(value)))) : fallback;
      return [{ selector, zone: enums.zone.includes(String(item.zone)) ? String(item.zone) : 'content', count: Math.max(1, Math.min(1000, Math.floor(Number(item.count) || 1))), avg_x_pct: bounded(item.avg_x_pct, 50), avg_y_pct: bounded(item.avg_y_pct, 50) }];
    });
  }
  for (const [key, value] of Object.entries(raw || {}).filter(([key]) => allowed.has(key)).slice(0, 24)) {
    if (typeof value === 'boolean' && key === 'ok') clean[key] = value;
    else if (typeof value === 'number' && Number.isFinite(value)) {
      if (key === 'amount') { if (eventType.startsWith('support_')) clean[key] = Math.max(0, Math.min(10000, Math.round(value))); }
      else clean[key] = Math.max(-1000000, Math.min(1000000, value));
    }
    else if (typeof value === 'string') {
      const text = value.replace(/[\r\n\u0000-\u001f]/g, '').slice(0, 48);
      const valid = key === 'selector' ? /^[a-z0-9#._:\[\]=" -]{1,48}$/i.test(text) : key === 'app_version' ? /^v?\d+\.\d+\.\d+$/.test(text) : key === 'sem' ? /^\d{1,2}$/.test(text) : (enums[key] || []).includes(text);
      if (valid) clean[key] = text;
    }
  }
  return clean;
}

function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i++) {
    out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return out === 0;
}

async function sha256Hex(str) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

function generatePasskey() {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let out = 'SGOU-';
  for (let i = 0; i < 4; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function deriveStudyPassPlan(amountInr) {
  const amt = Math.round(Number(amountInr) || 0);
  if (amt >= 100) return { plan: 'pass_30d', days: 30, queries: 500, label: '30-Day Semester Pass' };
  if (amt >= 50) return { plan: 'pass_14d', days: 14, queries: 200, label: '14-Day Revision Pass' };
  if (amt >= 25) return { plan: 'pass_3d', days: 3, queries: 75, label: '3-Day Exam Pass' };
  if (amt >= 15) return { plan: 'pass_24h', days: 1, queries: 25, label: '24-Hour Cram Pass' };
  return null;
}

const GEMINI_MODELS = [
  'gemini-3-flash-preview',
  'gemini-3.1-flash-lite-preview',
  'gemini-3.8-flash',
  'gemini-flash-latest'
];

async function callGeminiVisionReceipt(apiKey, base64Image) {
  const cleanBase64 = base64Image.replace(/^data:image\/\w+;base64,/, '');
  const prompt = `You are a bank receipt audit system. Analyze this Indian UPI payment receipt (PhonePe, Google Pay, Paytm, BHIM, Cred).
Extract these exact fields in valid JSON format:
{
  "recipient_vpa": "string", // Payee UPI ID or Payee Name (e.g. ahayas.info@oksbi or Ahayas)
  "amount_inr": 25,          // Number in Indian Rupees (without currency symbols)
  "utr_number": "string",     // 12-digit UPI transaction reference number / UTR
  "status": "SUCCESS"        // "SUCCESS", "FAILED", "PENDING", or "INVALID"
}
Rules:
- amount_inr MUST be a number representing the total transferred rupees.
- status must only be "SUCCESS" if the receipt explicitly shows payment completed / successful.
- Return ONLY the raw JSON string without markdown code fences.`;

  let lastErr = null;
  for (const model of GEMINI_MODELS) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{
            parts: [
              { text: prompt },
              { inlineData: { mimeType: 'image/jpeg', data: cleanBase64 } }
            ]
          }],
          generationConfig: {
            responseMimeType: 'application/json'
          }
        })
      });

      if (resp.ok) {
        const data = await resp.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) return JSON.parse(text);
      } else {
        const errText = await resp.text();
        lastErr = new Error(`Gemini Vision (${model} ${resp.status}): ${errText}`);
      }
    } catch (e) {
      lastErr = e;
    }
  }

  throw lastErr || new Error('All Gemini Vision models failed');
}

async function callGeminiStudyTutor(apiKey, courseCode, courseTitle, unitNum, promptType, unitText) {
  let systemPrompt = '';
  if (promptType === 'malayalam') {
    systemPrompt = `You are an expert university professor and academic mentor for Sreenarayana Guru Open University (SGOU) distance education students in Kerala.
Your task is to analyze the provided textbook excerpt and deliver a thorough, high-clarity academic breakdown in natural Malayalam script.

STRICT INSTRUCTIONS:
1. Explain the SPECIFIC academic concepts, technical terms, theories, and components found in the provided source material (e.g., if the text discusses CPU, Hardware, Firmware, or Software, explain exactly what each component does).
2. NEVER use generic placeholder phrases or filler statements.
3. Keep technical terms in English inside parentheses alongside Malayalam (e.g., കൺട്രോൾ യൂണിറ്റ് (Control Unit), ഫേംവെയർ (Firmware), എ.എൽ.യു (Arithmetic & Logic Unit)).
4. Structure:
   - ### പ്രധാന ആശയങ്ങൾ (Core Concepts): Clear, structured breakdown of the specific topics on this page.
   - ### പ്രായോഗിക ഉദാഹരണം (Real-world Example): 1 authentic, relatable real-world Kerala example explaining the mechanism.
   - ### പരീക്ഷാ ടിപ്പുകൾ (Exam Tips): High-yield points, common exam pitfalls, and definitions examiners expect in SGOU semester answer sheets.`;
  } else if (promptType === 'english') {
    systemPrompt = `You are a senior academic clarity specialist for SGOU distance university students.
Analyze the provided textbook text and produce a comprehensive, high-yield English study breakdown.

STRICT INSTRUCTIONS:
1. Ground your explanation 100% on the SPECIFIC concepts, architecture, or definitions in the provided text. Never use vague generalities.
2. Structure:
   - ### Core Concept Breakdown: Deep, clear academic explanation of the specific topics.
   - ### Key Academic Principles: 4-5 bullet points highlighting core definitions, working mechanisms, and distinctions. Bold critical terms.
   - ### Real-World Application: Practical industry or technological scenario.
   - ### Examiner Focus: Key differences or concepts frequently targeted in university examinations.`;
  } else if (promptType === 'questions') {
    systemPrompt = `You are an SGOU University Examination Board Question Paper Setter.
Based STRICTLY on the provided textbook excerpt, generate authentic predicted semester examination questions following the official SGOU Exam Pattern.

STRICT INSTRUCTIONS:
1. Every question must be directly grounded in the specific topics of the provided text. Never generate generic or unrelated questions.
2. Follow the SGOU Exam Pattern:
   - #### Part A (2 Marks each - 2 Questions): Direct definition, technical role, or short distinction (Answer in 2-3 sentences). Include a concise 1-sentence answer key/hint for each.
   - #### Part B (5 Marks - 1 Question): Short essay question on working principles, functional blocks, or processes. Include a 2-sentence answer key/hint.
   - #### Part C (15 Marks - 1 Question): Comprehensive analytical evaluation, architectural breakdown, or comparative study. Include key scoring points.`;
  } else { // revision
    systemPrompt = `You are an elite exam preparation coach for SGOU distance learners.
Transform the provided textbook excerpt into an ultra-dense, authentic revision cheat-sheet.

STRICT INSTRUCTIONS:
1. Capture the actual names, components, definitions, and functions mentioned in the excerpt.
2. Structure:
   - **Core Thesis**: The central academic takeaway of this specific section.
   - **High-Yield Revision Points**: 5 essential facts/definitions to memorize before entering the exam hall.
   - **Key Distinctions**: Precise technical contrasts (e.g. Hardware vs Firmware, Primary vs Secondary).
   - **Common Exam Pitfalls**: Critical mistakes and confusions to avoid on semester papers.`;
  }

  const promptText = `Course: ${courseCode || 'SGOU Course'} ${courseTitle ? '(' + courseTitle + ')' : ''}
Unit / Page: Unit ${unitNum || 1}
Mode: ${promptType}

--- SOURCE TEXTBOOK EXCERPT ---
${unitText || 'Course material context for ' + courseCode + ' Unit ' + unitNum}
--- END EXCERPT ---

Generate the comprehensive study breakdown now in clean GitHub-flavored Markdown.`;

  const errors = [];
  let isQuota = false;
  let isUnavailable = false;

  for (const model of GEMINI_MODELS) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify({
          contents: [{
            parts: [
              { text: systemPrompt + '\n\n' + promptText }
            ]
          }],
          generationConfig: {
            temperature: promptType === 'questions' ? 0.4 : 0.2
          }
        })
      });

      if (resp.ok) {
        const data = await resp.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) return text;
      } else {
        const errText = await resp.text();
        if (resp.status === 429) isQuota = true;
        if (resp.status === 503) isUnavailable = true;
        errors.push(`${model} HTTP ${resp.status}: ${errText}`);
      }
    } catch (e) {
      if (e.name === 'TimeoutError') isUnavailable = true;
      errors.push(`${model} exception: ${e.message}`);
    }
  }

  const err = new Error(
    isQuota
      ? 'Daily AI generation quota reached. Please upgrade to a Study Pass or try again tomorrow.'
      : (isUnavailable
          ? 'AI Study Tutor is currently experiencing high demand. Please try again in a few moments.'
          : `Gemini API failure: ${errors.join(' | ')}`)
  );
  err.status = isQuota ? 429 : (isUnavailable ? 503 : 500);
  err.code = isQuota ? 'QUOTA_EXCEEDED' : (isUnavailable ? 'HIGH_DEMAND' : 'API_ERROR');
  throw err;
}

// Edge Rate Limiting Maps (Sliding 60-second window per client IP)
const telemetryRateLimitMap = new Map();
const queryRateLimitMap = new Map();
const adminResetRateLimitMap = new Map();
const aiTutorRateLimitMap = new Map();

function isClientRateLimited(map, clientIp, maxPerMinute) {
  if (!clientIp) return false;
  if (clientIp === '127.0.0.1' || clientIp === '::1' || clientIp === 'localhost') return false;

  const now = Date.now();
  const windowStart = now - 60000;
  if (map.size > 250) {
    for (const [k, ts] of map.entries()) {
      if (!ts.length || ts[ts.length - 1] < windowStart) map.delete(k);
    }
  }

  let timestamps = map.get(clientIp);
  if (!timestamps) {
    timestamps = [];
    map.set(clientIp, timestamps);
  }

  while (timestamps.length > 0 && timestamps[0] < windowStart) {
    timestamps.shift();
  }

  if (timestamps.length >= maxPerMinute) {
    return true;
  }

  timestamps.push(now);
  return false;
}

function getCorsOrigin(request) {
  const origin = request.headers.get('Origin');
  if (!origin) return '*'; // Direct browser navigation or non-browser client
  try {
    const parsed = new URL(origin);
    const host = parsed.hostname.toLowerCase();
    if (ALLOWED_ORIGINS.has(origin.toLowerCase())) return origin;
    if (host === 'localhost' || host === '127.0.0.1') return origin;
  } catch (_) {}
  return null; // Disallowed origin
}

let d1SchemaReadyPromise = null;

async function ensureD1Schema(db, force = false) {
  if (!db) return;
  if (!force && d1SchemaReadyPromise) return d1SchemaReadyPromise;
  d1SchemaReadyPromise = (async () => {
    await db.batch([
      db.prepare(`CREATE TABLE IF NOT EXISTS telemetry_sessions (session_id TEXT PRIMARY KEY, user_id TEXT, is_returning INTEGER DEFAULT 0, visit_count INTEGER DEFAULT 1, is_active INTEGER DEFAULT 0, country TEXT, region TEXT, city TEXT, postal_code TEXT, latitude REAL, longitude REAL, isp TEXT, colo TEXT, device_type TEXT, screen_res TEXT, viewport TEXT, dpr REAL, ram_gb REAL, cpu_cores INTEGER, touch INTEGER DEFAULT 0, is_pwa INTEGER DEFAULT 0, network_type TEXT, downlink_mbps REAL, rtt_ms INTEGER, save_data INTEGER DEFAULT 0, theme TEXT, start_time TIMESTAMP DEFAULT CURRENT_TIMESTAMP, last_active TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`),
      db.prepare(`CREATE TABLE IF NOT EXISTS telemetry_users (user_id TEXT PRIMARY KEY, first_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP, last_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP, total_sessions INTEGER DEFAULT 1, total_downloads INTEGER DEFAULT 0, total_reads INTEGER DEFAULT 0, total_events INTEGER DEFAULT 0, total_errors INTEGER DEFAULT 0, total_lags INTEGER DEFAULT 0, total_rages INTEGER DEFAULT 0, total_dwell_sec REAL DEFAULT 0, country TEXT, region TEXT, city TEXT, device_type TEXT, preferred_programme TEXT)`),
      db.prepare(`CREATE TABLE IF NOT EXISTS telemetry_events (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL, user_id TEXT, event_type TEXT NOT NULL, page_url TEXT, time_offset_ms INTEGER, selector TEXT, text_snippet TEXT, details_json TEXT, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`),
      db.prepare(`CREATE TABLE IF NOT EXISTS zero_search_ledger (query TEXT PRIMARY KEY, category TEXT, hit_count INTEGER DEFAULT 1, last_searched TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`),
      db.prepare(`CREATE TABLE IF NOT EXISTS rage_click_ledger (element_selector TEXT PRIMARY KEY, text_sample TEXT, rage_count INTEGER DEFAULT 1, last_rage TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`),
      db.prepare(`CREATE TABLE IF NOT EXISTS reading_dwell_ledger (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT, course_code TEXT NOT NULL, page_number INTEGER DEFAULT 1, dwell_seconds REAL NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`),
      db.prepare(`CREATE TABLE IF NOT EXISTS programme_ledger (programme TEXT PRIMARY KEY, level_tier TEXT, session_count INTEGER DEFAULT 0, read_count INTEGER DEFAULT 0, download_count INTEGER DEFAULT 0, search_count INTEGER DEFAULT 0, total_dwell_sec REAL DEFAULT 0, last_active TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`),
      db.prepare(`CREATE TABLE IF NOT EXISTS daily_stats_ledger (day_ist TEXT PRIMARY KEY, sessions INTEGER DEFAULT 0, reads INTEGER DEFAULT 0, downloads INTEGER DEFAULT 0, searches INTEGER DEFAULT 0, errors INTEGER DEFAULT 0, lags INTEGER DEFAULT 0, rages INTEGER DEFAULT 0, deads INTEGER DEFAULT 0)`),
      db.prepare(`CREATE TABLE IF NOT EXISTS ui_attention_ledger (selector_zone TEXT PRIMARY KEY, selector TEXT NOT NULL, zone TEXT NOT NULL, text_sample TEXT, click_count INTEGER DEFAULT 0, x_sum INTEGER DEFAULT 0, y_sum INTEGER DEFAULT 0, samples INTEGER DEFAULT 0, last_clicked TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`),
      db.prepare(`CREATE TABLE IF NOT EXISTS telemetry_aggregate_ledger (day_ist TEXT NOT NULL, event_type TEXT NOT NULL, route_category TEXT NOT NULL, event_count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day_ist, event_type, route_category))`),
      db.prepare(`CREATE TABLE IF NOT EXISTS feedback_ledger (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT, user_id TEXT, kind TEXT NOT NULL DEFAULT 'feedback', category TEXT NOT NULL, sentiment TEXT, message TEXT NOT NULL, doc_spec TEXT, doc_title TEXT, contact TEXT, diagnostics_json TEXT, status TEXT NOT NULL DEFAULT 'new', created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`),
      db.prepare(`CREATE TABLE IF NOT EXISTS ai_quota_usage (quota_key TEXT NOT NULL, day_ist TEXT NOT NULL, used_count INTEGER DEFAULT 0, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (quota_key, day_ist))`)
    ]);

    const [sessInfo, evtInfo, usrInfo] = await db.batch([
      db.prepare('PRAGMA table_info(telemetry_sessions)'),
      db.prepare('PRAGMA table_info(telemetry_events)'),
      db.prepare('PRAGMA table_info(telemetry_users)')
    ]);

    const sessCols = new Set((sessInfo.results || []).map(c => c.name));
    const evtCols = new Set((evtInfo.results || []).map(c => c.name));
    const usrCols = new Set((usrInfo.results || []).map(c => c.name));

    const alterStmts = [];
    if (!sessCols.has('user_id')) alterStmts.push(db.prepare('ALTER TABLE telemetry_sessions ADD COLUMN user_id TEXT'));
    if (!sessCols.has('is_returning')) alterStmts.push(db.prepare('ALTER TABLE telemetry_sessions ADD COLUMN is_returning INTEGER DEFAULT 0'));
    if (!sessCols.has('visit_count')) alterStmts.push(db.prepare('ALTER TABLE telemetry_sessions ADD COLUMN visit_count INTEGER DEFAULT 1'));
    if (!sessCols.has('is_active')) alterStmts.push(db.prepare('ALTER TABLE telemetry_sessions ADD COLUMN is_active INTEGER DEFAULT 0'));

    if (!evtCols.has('user_id')) alterStmts.push(db.prepare('ALTER TABLE telemetry_events ADD COLUMN user_id TEXT'));

    const needUserBackfill = !usrCols.has('total_events');
    if (!usrCols.has('total_events')) alterStmts.push(db.prepare('ALTER TABLE telemetry_users ADD COLUMN total_events INTEGER DEFAULT 0'));
    if (!usrCols.has('total_errors')) alterStmts.push(db.prepare('ALTER TABLE telemetry_users ADD COLUMN total_errors INTEGER DEFAULT 0'));
    if (!usrCols.has('total_lags')) alterStmts.push(db.prepare('ALTER TABLE telemetry_users ADD COLUMN total_lags INTEGER DEFAULT 0'));
    if (!usrCols.has('total_rages')) alterStmts.push(db.prepare('ALTER TABLE telemetry_users ADD COLUMN total_rages INTEGER DEFAULT 0'));
    if (!usrCols.has('total_dwell_sec')) alterStmts.push(db.prepare('ALTER TABLE telemetry_users ADD COLUMN total_dwell_sec REAL DEFAULT 0'));

    if (alterStmts.length) {
      await db.batch(alterStmts);
    }

    await db.batch([
      db.prepare('CREATE INDEX IF NOT EXISTS idx_sess_user ON telemetry_sessions(user_id)'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_sess_active_user ON telemetry_sessions(last_active, user_id)'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_sess_time_user ON telemetry_sessions(start_time, user_id, is_returning, visit_count)'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_usr_last_seen ON telemetry_users(last_seen DESC)'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_evt_type_time ON telemetry_events(event_type, created_at)'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_evt_uid_id ON telemetry_events(user_id, id DESC)'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_evt_sess_type ON telemetry_events(session_id, event_type, id)'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_evt_created ON telemetry_events(created_at)'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_dwell_time_sess ON reading_dwell_ledger(created_at, session_id, dwell_seconds)'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_ui_att_clicks ON ui_attention_ledger(click_count DESC)'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_fb_kind ON feedback_ledger(kind)'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_fb_status ON feedback_ledger(status)'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_fb_created ON feedback_ledger(created_at DESC)')
    ]);

    if (needUserBackfill) {
      try {
        await db.prepare(`
          UPDATE telemetry_users SET
            total_events = COALESCE((SELECT COUNT(*) FROM telemetry_events WHERE telemetry_events.user_id = telemetry_users.user_id), 0),
            total_errors = COALESCE((SELECT COUNT(*) FROM telemetry_events WHERE telemetry_events.user_id = telemetry_users.user_id AND event_type IN ('reader_error', 'js_error', 'promise_rejection', 'asset_error', 'api_error')), 0),
            total_lags = COALESCE((SELECT COUNT(*) FROM telemetry_events WHERE telemetry_events.user_id = telemetry_users.user_id AND event_type IN ('ui_lag', 'pdf_slow_load')), 0),
            total_rages = COALESCE((SELECT COUNT(*) FROM telemetry_events WHERE telemetry_events.user_id = telemetry_users.user_id AND event_type = 'rage_click'), 0)
        `).run();
      } catch (_) {}
    }
  })().catch(err => {
    d1SchemaReadyPromise = null;
    throw err;
  });
  return d1SchemaReadyPromise;
}

export default {
  async fetch(request, env, ctx) {
    const corsOrigin = getCorsOrigin(request);
    if (!corsOrigin) {
      return new Response(JSON.stringify({ error: 'Origin not allowed' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const corsHeaders = {
      'Access-Control-Allow-Origin': corsOrigin,
      'Access-Control-Allow-Methods': 'GET, HEAD, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Range, Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin'
    };

    // 1. CORS Preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const urlObj = new URL(request.url);
    const pathname = urlObj.pathname;
    const clientIp = request.headers.get('cf-connecting-ip') || (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';

    const queryHeaders = {
      ...corsHeaders,
      'Content-Type': 'application/json',
      'Cache-Control': 'private, max-age=15, stale-while-revalidate=30'
    };

    // ========================================================================
    // 2. INGESTION ROUTE: /api/telemetry (POST)
    // ========================================================================
    if (pathname === '/api/telemetry' && request.method === 'POST') {
      // Edge Rate Limiting: Max 30 flushes per minute per client IP
      if (isClientRateLimited(telemetryRateLimitMap, clientIp, 30)) {
        return new Response(JSON.stringify({ error: 'Rate limit exceeded: Max 30 telemetry flushes per minute.' }), {
          status: 429,
          headers: {
            ...corsHeaders,
            'Content-Type': 'application/json',
            'Retry-After': '60'
          }
        });
      }

      try {
        const contentLength = Number(request.headers.get('content-length') || 0);
        if (contentLength > 32768) return new Response(JSON.stringify({ error: 'Payload too large' }), { status: 413, headers: corsHeaders });
        const rawPayload = await request.text();
        if (new TextEncoder().encode(rawPayload).byteLength > 32768) return new Response(JSON.stringify({ error: 'Payload too large' }), { status: 413, headers: corsHeaders });
        const payload = JSON.parse(rawPayload);
        if (payload.forget_session === true) {
          const sessionId = typeof payload.sid === 'string' ? payload.sid : '';
          const legacyUid = typeof payload.legacy_uid === 'string' ? payload.legacy_uid : '';
          if (!/^s_[a-z0-9_]{1,40}$/.test(sessionId) || (legacyUid && !/^(?:u|usr)_[a-z0-9_]{1,80}$/i.test(legacyUid)) || !env || !env.DB) return new Response(JSON.stringify({ error: 'Invalid session deletion request' }), { status: 400, headers: corsHeaders });
          await ensureD1Schema(env.DB);
          const deletes = [
            env.DB.prepare('DELETE FROM telemetry_events WHERE session_id = ?').bind(sessionId),
            env.DB.prepare('DELETE FROM reading_dwell_ledger WHERE session_id = ?').bind(sessionId),
            env.DB.prepare('DELETE FROM telemetry_sessions WHERE session_id = ?').bind(sessionId)
          ];
          if (legacyUid) deletes.push(
            env.DB.prepare('DELETE FROM reading_dwell_ledger WHERE session_id IN (SELECT session_id FROM telemetry_sessions WHERE user_id = ?)').bind(legacyUid),
            env.DB.prepare('DELETE FROM telemetry_events WHERE user_id = ?').bind(legacyUid),
            env.DB.prepare('DELETE FROM telemetry_sessions WHERE user_id = ?').bind(legacyUid),
            env.DB.prepare('DELETE FROM telemetry_users WHERE user_id = ?').bind(legacyUid),
            env.DB.prepare('DELETE FROM feedback_ledger WHERE user_id = ?').bind(legacyUid)
          );
          await env.DB.batch(deletes);
          return new Response(JSON.stringify({ ok: true, session_data_deleted: true, legacy_data_deleted: Boolean(legacyUid) }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
        }
        if (payload.aggregate_only === true) {
          const acceptedRoutes = new Set(['home', 'programme', 'course', 'reader', 'search', 'library', 'browse', 'settings']);
          const aggregates = Array.isArray(payload.aggregates) ? payload.aggregates.slice(0, 24) : [];
          if (!aggregates.length || !env || !env.DB) return new Response(JSON.stringify({ ok: false, error: 'Aggregate sink unavailable' }), { status: 503, headers: corsHeaders });
          await ensureD1Schema(env.DB);
          const batch = [];
          for (const item of aggregates) {
            const eventType = String(item.event_type || '');
            const routeCategory = String(item.route_category || '');
            const count = Math.floor(Number(item.count));
            if (!SAFE_TELEMETRY_EVENTS.has(eventType) || !acceptedRoutes.has(routeCategory) || !Number.isFinite(count) || count < 1 || count > 100) continue;
            batch.push(env.DB.prepare(`INSERT INTO telemetry_aggregate_ledger (day_ist, event_type, route_category, event_count) VALUES (date('now', '+5 hours', '+30 minutes'), ?, ?, ?) ON CONFLICT(day_ist, event_type, route_category) DO UPDATE SET event_count = MIN(1000000, telemetry_aggregate_ledger.event_count + excluded.event_count)`).bind(eventType, routeCategory, count));
          }
          if (batch.length) await env.DB.batch(batch);
          return new Response(JSON.stringify({ ok: true, aggregate_only: true, accepted: batch.length }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
        }
        const { sid, profile = {}, events = [] } = payload;
        const uid = null;
        const is_returning = 0;
        const visit_count = 1;
        const is_active = 1;
        if (!sid || typeof sid !== 'string' || sid.length > 48 || !Array.isArray(events) || events.length > 12) {
          return new Response(JSON.stringify({ error: 'Invalid telemetry batch' }), { status: 400, headers: corsHeaders });
        }

        // If Cloudflare D1 is bound, ensure schema & execute lean batch writes + atomic rollups
        if (env && env.DB) {
          await ensureD1Schema(env.DB);
          const dbBatch = [];
          const shouldSyncSession = payload.sync_session !== 0;

          if (shouldSyncSession) {
            dbBatch.push(env.DB.prepare(`
              INSERT INTO telemetry_sessions (
                session_id, user_id, is_returning, visit_count, is_active,
                country, region, city, postal_code, latitude, longitude,
                isp, colo, device_type, screen_res, viewport, dpr, ram_gb, cpu_cores,
                touch, is_pwa, network_type, downlink_mbps, rtt_ms, save_data, theme, last_active
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
              ON CONFLICT(session_id) DO UPDATE SET
                last_active = CURRENT_TIMESTAMP,
                user_id = NULL, is_returning = 0, visit_count = 1, is_active = excluded.is_active,
                country = NULL, region = NULL, city = NULL, postal_code = NULL, latitude = NULL, longitude = NULL,
                isp = NULL, colo = NULL, device_type = 'unknown', screen_res = NULL, viewport = NULL, dpr = NULL,
                ram_gb = NULL, cpu_cores = NULL, touch = 0, is_pwa = 0, network_type = NULL,
                downlink_mbps = NULL, rtt_ms = NULL, save_data = 0,
                theme = excluded.theme
            `).bind(
              sid,
              uid,
              is_returning ? 1 : 0,
              visit_count,
              is_active ? 1 : 0,
              null, null, null, null, null, null, null, null,
              'unknown', null, null, null, null, null, 0, 0,
              null, null, null, 0, profile.theme === 'light' || profile.theme === 'dark' ? profile.theme : 'system'
            ));
          }

          const eventStmt = env.DB.prepare(`
            INSERT INTO telemetry_events (session_id, user_id, event_type, page_url, time_offset_ms, selector, text_snippet, details_json)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `);
          const uiAttStmt = env.DB.prepare(`
            INSERT INTO ui_attention_ledger (selector_zone, selector, zone, text_sample, click_count, x_sum, y_sum, samples, last_clicked)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(selector_zone) DO UPDATE SET
              text_sample = COALESCE(NULLIF(excluded.text_sample, ''), ui_attention_ledger.text_sample),
              click_count = ui_attention_ledger.click_count + excluded.click_count,
              x_sum = ui_attention_ledger.x_sum + excluded.x_sum,
              y_sum = ui_attention_ledger.y_sum + excluded.y_sum,
              samples = ui_attention_ledger.samples + excluded.samples,
              last_clicked = CURRENT_TIMESTAMP
          `);

          let eventsAdded = 0;
          let errorsAdded = 0;
          let lagsAdded = 0;
          let ragesAdded = 0;
          let deadsAdded = 0;
          let downloadsAdded = 0;
          let readsAdded = 0;
          let searchesAdded = 0;
          let dwellAdded = 0;
          let bootAdded = 0;
          const progRollups = new Map();

          for (const evt of events) {
            const t = SAFE_TELEMETRY_EVENTS.has(evt.t) ? evt.t : 'other';
            if (t === 'section_in_view' || t === 'route_view') continue;
            const rawDetails = evt.d && typeof evt.d === 'object' && !Array.isArray(evt.d) ? evt.d : {};
            const rawPath = String(evt.url || '/').split(/[?#]/, 1)[0];
            const pathCategory = telemetryRouteCategory(rawPath);
            const d = sanitizeTelemetryDetails(rawDetails, pathCategory, t);

            // Fold UI click summaries into ui_attention_ledger instead of bloating telemetry_events
            if (t === 'ui_attention_summary' && Array.isArray(d.items)) {
              for (const it of d.items.slice(0, 12)) {
                const sel = String(it.selector || 'unknown').slice(0, 90);
                const zone = String(it.zone || 'content').slice(0, 32);
                const cnt = Math.max(1, Number(it.count) || 1);
                const ax = Number(it.avg_x_pct) || 50;
                const ay = Number(it.avg_y_pct) || 50;
                dbBatch.push(uiAttStmt.bind(`${zone}|${sel}`, sel, zone, String(it.text || '').slice(0, 48), cnt, ax * cnt, ay * cnt, cnt));
              }
              continue;
            }
            if (t === 'ui_click') {
              const sel = String(d.selector || 'unknown').slice(0, 90);
              const zone = String(d.zone || 'content').slice(0, 32);
              const ax = Number(d.x_pct) || 50;
              const ay = Number(d.y_pct) || 50;
              dbBatch.push(uiAttStmt.bind(`${zone}|${sel}`, sel, zone, String(d.text || '').slice(0, 48), 1, ax, ay, 1));
              continue;
            }

            eventsAdded++;
            if (t === 'app_boot') bootAdded++;
            if (t === 'document_download' || t === 'reader_download') downloadsAdded++;
            if (t === 'reader_open' || t === 'reader_load') readsAdded++;
            if (t === 'search' || t === 'zero_search') searchesAdded++;
            if (t === 'rage_click') ragesAdded++;
            if (t === 'dead_click') deadsAdded++;
            if (t === 'ui_lag' || t === 'pdf_slow_load') lagsAdded++;
            if (t === 'reader_error' || t === 'js_error' || t === 'promise_rejection' || t === 'asset_error' || t === 'api_error') errorsAdded++;

            dbBatch.push(eventStmt.bind(
              sid,
              uid || null,
              t,
              `/${pathCategory}`,
              0,
              d.selector || d.el || d.tag || null,
              d.text || null,
              JSON.stringify(d)
            ));

            // Track Programme rollups
            const progName = String(d.prog || d.code || '').trim();
            if (progName && (t === 'programme_open' || t === 'subject_open' || t === 'reader_open' || t === 'reader_load' || t === 'document_download' || t === 'reader_download' || t === 'reader_page_dwell' || t === 'search')) {
              const pr = progRollups.get(progName) || { lv: d.lv || '', sessions: 0, reads: 0, downloads: 0, searches: 0, dwell: 0 };
              if (d.lv && !pr.lv) pr.lv = String(d.lv);
              if (t === 'programme_open' || t === 'subject_open') pr.sessions++;
              if (t === 'reader_open' || t === 'reader_load') pr.reads++;
              if (t === 'document_download' || t === 'reader_download') pr.downloads++;
              if (t === 'search') pr.searches++;
              progRollups.set(progName, pr);
            }

            // Track Zero-Searches
            if (t === 'zero_search') {
              dbBatch.push(env.DB.prepare(`
                INSERT INTO zero_search_ledger (query, category, hit_count, last_searched)
                VALUES (?, ?, 1, CURRENT_TIMESTAMP)
                ON CONFLICT(query) DO UPDATE SET hit_count = hit_count + 1, last_searched = CURRENT_TIMESTAMP
              `).bind('(query omitted)', d.kind || 'ALL'));
            }

            // Track Rage Clicks
            if (t === 'rage_click' && d.selector) {
              dbBatch.push(env.DB.prepare(`
                INSERT INTO rage_click_ledger (element_selector, text_sample, rage_count, last_rage)
                VALUES (?, ?, 1, CURRENT_TIMESTAMP)
                ON CONFLICT(element_selector) DO UPDATE SET rage_count = rage_count + 1, last_rage = CURRENT_TIMESTAMP
              `).bind(String(d.selector).slice(0, 100), String(d.text || '').slice(0, 50)));
            }

            // Track Reading Dwell (consolidated per document)
            if (t === 'reader_page_dwell' && d.course_code) {
              const dwellSec = Number(d.dwell_seconds ?? d.dwell_sec ?? (d.duration_ms ? d.duration_ms / 1000 : 0)) || 0;
              if (dwellSec >= 1 && dwellSec <= 3600) {
                dwellAdded += dwellSec;
                if (progName && progRollups.has(progName)) progRollups.get(progName).dwell += dwellSec;
                dbBatch.push(env.DB.prepare(`
                  INSERT INTO reading_dwell_ledger (session_id, course_code, page_number, dwell_seconds)
                  VALUES (?, ?, ?, ?)
                `).bind(sid, d.course_code, d.page || 1, dwellSec));
              }
            }
          }

          for (const [pName, pr] of progRollups.entries()) {
            dbBatch.push(env.DB.prepare(`
              INSERT INTO programme_ledger (programme, level_tier, session_count, read_count, download_count, search_count, total_dwell_sec, last_active)
              VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
              ON CONFLICT(programme) DO UPDATE SET
                level_tier = COALESCE(NULLIF(excluded.level_tier, ''), programme_ledger.level_tier),
                session_count = programme_ledger.session_count + excluded.session_count,
                read_count = programme_ledger.read_count + excluded.read_count,
                download_count = programme_ledger.download_count + excluded.download_count,
                search_count = programme_ledger.search_count + excluded.search_count,
                total_dwell_sec = programme_ledger.total_dwell_sec + excluded.total_dwell_sec,
                last_active = CURRENT_TIMESTAMP
            `).bind(pName.slice(0, 64), pr.lv || null, Math.max(1, pr.sessions), pr.reads, pr.downloads, pr.searches, Math.round(pr.dwell * 10) / 10));
          }

          if (bootAdded > 0 || readsAdded > 0 || downloadsAdded > 0 || searchesAdded > 0 || errorsAdded > 0 || lagsAdded > 0 || ragesAdded > 0 || deadsAdded > 0) {
            dbBatch.push(env.DB.prepare(`
              INSERT INTO daily_stats_ledger (day_ist, sessions, reads, downloads, searches, errors, lags, rages, deads)
              VALUES (date('now', '+330 minutes'), ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(day_ist) DO UPDATE SET
                sessions = daily_stats_ledger.sessions + excluded.sessions,
                reads = daily_stats_ledger.reads + excluded.reads,
                downloads = daily_stats_ledger.downloads + excluded.downloads,
                searches = daily_stats_ledger.searches + excluded.searches,
                errors = daily_stats_ledger.errors + excluded.errors,
                lags = daily_stats_ledger.lags + excluded.lags,
                rages = daily_stats_ledger.rages + excluded.rages,
                deads = daily_stats_ledger.deads + excluded.deads
            `).bind(bootAdded, readsAdded, downloadsAdded, searchesAdded, errorsAdded, lagsAdded, ragesAdded, deadsAdded));
          }

          // Probabilistic rolling 7d / 14d raw cleanup (~0.5% of batches, bounded <= 400 rows, non-blocking)
          const runBatchWork = async () => {
            if (dbBatch.length > 35) {
              return new Response(JSON.stringify({ error: 'Telemetry batch exceeds storage operation limit' }), { status: 413, headers: corsHeaders });
            }
            if (dbBatch.length) await env.DB.batch(dbBatch);
            if (Math.random() < 0.005) {
              await env.DB.batch([
                env.DB.prepare("DELETE FROM telemetry_events WHERE id IN (SELECT id FROM telemetry_events WHERE event_type IN ('ui_click', 'route_view', 'web_vital', 'reader_zoom', 'reader_comfort_change', 'reader_doc_switch', 'reader_selection_action') AND created_at < datetime('now', '-7 days') LIMIT 400)"),
                env.DB.prepare("DELETE FROM telemetry_events WHERE id IN (SELECT id FROM telemetry_events WHERE created_at < datetime('now', '-14 days') LIMIT 400)"),
                env.DB.prepare("DELETE FROM reading_dwell_ledger WHERE id IN (SELECT id FROM reading_dwell_ledger WHERE created_at < datetime('now', '-14 days') LIMIT 400)")
              ]).catch(() => {});
            }
          };

          if (ctx && ctx.waitUntil) {
            ctx.waitUntil(runBatchWork());
          } else {
            await runBatchWork();
          }
        }

        return new Response(JSON.stringify({ ok: true, received: events.length }), {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      } catch (err) {
        return new Response(JSON.stringify({ error: err.message }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      }
    }

    // ========================================================================
    // 2b. UNIFIED FEEDBACK & DOCUMENT ISSUE INGESTION: /api/feedback (POST)
    // ========================================================================
    if (pathname === '/api/feedback' && request.method === 'POST') {
      if (isClientRateLimited(telemetryRateLimitMap, clientIp, 15)) {
        return new Response(JSON.stringify({ ok: false, error: 'Too many submissions. Please wait a minute.' }), {
          status: 429,
          headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Retry-After': '60' }
        });
      }
      try {
        const body = await request.json();
        const kind = body.kind === 'doc_issue' ? 'doc_issue' : 'feedback';
        const category = String(body.category || 'General').slice(0, 80);
        const sentiment = body.sentiment ? String(body.sentiment).slice(0, 32) : null;
        const message = String(body.message || category).slice(0, 2000);
        const docSpec = body.doc_spec ? String(body.doc_spec).slice(0, 120) : null;
        const docTitle = body.doc_title ? String(body.doc_title).slice(0, 160) : null;
        const contact = body.contact ? String(body.contact).slice(0, 120) : null;
        const diagnostics = body.diagnostics ? JSON.stringify(body.diagnostics).slice(0, 4000) : null;
        const fSid = body.sid ? String(body.sid).slice(0, 80) : null;
        const fUid = body.uid ? String(body.uid).slice(0, 80) : null;

        let insertedId = Date.now();
        if (env && env.DB) {
          await ensureD1Schema(env.DB);
          const info = await env.DB.prepare(`
            INSERT INTO feedback_ledger (
              session_id, user_id, kind, category, sentiment, message,
              doc_spec, doc_title, contact, diagnostics_json, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new')
          `).bind(fSid, fUid, kind, category, sentiment, message, docSpec, docTitle, contact, diagnostics).run();
          if (info?.meta?.last_row_id) insertedId = info.meta.last_row_id;
        }
        return new Response(JSON.stringify({ ok: true, id: insertedId }), {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      } catch (err) {
        return new Response(JSON.stringify({ ok: false, error: err.message }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      }
    }

    // ========================================================================
    // 3. DASHBOARD QUERY ROUTE: /api/analytics/query (GET or POST)
    // ========================================================================
    if (pathname === '/api/analytics/query') {
      // Edge Rate Limiting: Max 60 queries per minute per client IP
      if (isClientRateLimited(queryRateLimitMap, clientIp, 60)) {
        return new Response(JSON.stringify({ error: 'Rate limit exceeded: Max 60 queries per minute.' }), {
          status: 429,
          headers: {
            ...corsHeaders,
            'Content-Type': 'application/json',
            'Retry-After': '60'
          }
        });
      }

      // Validate Authorization token strictly via Cloudflare Environment Variable
      const configuredSecret = (env && (env.ADMIN_SECRET || env.ADMIN_SECRET_TOKEN || '')).trim();
      if (!configuredSecret) {
        return new Response(JSON.stringify({ 
          error: 'Server authentication misconfigured: ADMIN_SECRET environment variable is not configured in Cloudflare Worker settings.' 
        }), {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      }

      const authHeader = request.headers.get('Authorization') || '';
      const token = (authHeader.startsWith('Bearer ') || /^bearer\s+/i.test(authHeader)
        ? authHeader.replace(/^Bearer\s+/i, '')
        : '').trim();

      if (!token || !timingSafeEqual(token, configuredSecret)) {
        return new Response(JSON.stringify({ error: 'Unauthorized: Invalid or missing token' }), {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      }

      const action = urlObj.searchParams.get('action') || 'overview';

      if (!env || !env.DB) {
        return new Response(JSON.stringify({
          status: 'awaiting_d1_binding',
          message: 'Cloudflare D1 binding [DB] not detected. Run `npx wrangler d1 create sgou-telemetry` to initialize.',
          overview: { total_sessions: 0, today_sessions: 0, zero_searches_count: 0, rage_clicks_count: 0, avg_dwell_seconds: 0 },
          geo: [],
          zero_searches: [],
          rage_clicks: [],
          devices: [],
          networks: [],
          recent_events: [],
          funnel: { landing: 0, searched: 0, inspected: 0, completed: 0, pct_searched: 0, pct_inspected: 0, pct_completed: 0 }
        }), {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      }

      await ensureD1Schema(env.DB);

      const IST_OFFSET = '+330 minutes';

      function getTimeFilter(param, col = 'start_time') {
        const p = (param || 'all').toLowerCase();
        if (p === 'today') return `${col} >= datetime('now', '${IST_OFFSET}', 'start of day', '-330 minutes')`;
        if (p === '24h') return `${col} >= datetime('now', '-24 hours')`;
        if (p === '7d') return `${col} >= datetime('now', '${IST_OFFSET}', 'start of day', '-6 days', '-330 minutes')`;
        if (p === '30d') return `${col} >= datetime('now', '${IST_OFFSET}', 'start of day', '-29 days', '-330 minutes')`;
        return '1=1';
      }

      // NIST Type 7 linear-interpolated percentile (p in [0, 1]) on sorted numeric array
      function calcPercentile(sortedArr, p) {
        if (!sortedArr || !sortedArr.length) return 0;
        if (sortedArr.length === 1) return Math.round(sortedArr[0] * 100) / 100;
        const idx = p * (sortedArr.length - 1);
        const lo = Math.floor(idx);
        const hi = Math.ceil(idx);
        const val = sortedArr[lo] + (idx - lo) * (sortedArr[hi] - sortedArr[lo]);
        return Math.round(val * 100) / 100;
      }

      // Bounded exponential UX Health Score (100 = friction-free, 0 = severe)
      function calcUxHealth({ totalSessions, rages = 0, deads = 0, errors = 0, lags = 0 }) {
        const denom = Math.max(1, totalSessions || 0);
        const weightedEvents = (rages * 3) + (deads * 1.5) + (errors * 5) + (lags * 1.0);
        const weightedRate = Math.round((weightedEvents / denom) * 100) / 100;
        const healthScore = totalSessions > 0
          ? Math.max(0, Math.min(100, Math.round(100 * Math.exp(-weightedRate / 4))))
          : 100;
        let status = 'LOW';
        if (healthScore < 55 || weightedRate >= 2.5) status = 'ELEVATED';
        else if (healthScore < 80 || weightedRate >= 0.8) status = 'MODERATE';
        return { score: healthScore, health_score: healthScore, weighted_rate: weightedRate, status };
      }

      const edgeCache = (typeof caches !== 'undefined' && caches.default) ? caches.default : null;
      const cacheableActions = new Set([
        'overview', 'funnel', 'comparison', 'timeseries', 'heatmatrix', 'geo', 'devices',
        'programme_leaderboard', 'reader_perf', 'frictions', 'ui_attention', 'possibilities',
        'ui_heuristics', 'monetization', 'users', 'search_clustering'
      ]);
      const freshParam = urlObj.searchParams.get('fresh') === '1';
      let edgeCacheKey = null;
      if (request.method === 'GET' && edgeCache && cacheableActions.has(action) && !freshParam) {
        const tfKey = urlObj.searchParams.get('timeframe') || urlObj.searchParams.get('period') || 'all';
        const qKey = urlObj.searchParams.get('q') || '';
        const fKey = urlObj.searchParams.get('filter') || '';
        edgeCacheKey = new Request(`https://sgou-internal-cache/api/analytics?action=${encodeURIComponent(action)}&tf=${encodeURIComponent(tfKey)}&q=${encodeURIComponent(qKey)}&f=${encodeURIComponent(fKey)}`);
        const hit = await edgeCache.match(edgeCacheKey).catch(() => null);
        if (hit) {
          const hitHeaders = new Headers(hit.headers);
          for (const [k, v] of Object.entries(corsHeaders)) hitHeaders.set(k, v);
          hitHeaders.set('X-SGOU-Cache', 'HIT');
          return new Response(hit.body, { status: hit.status, headers: hitHeaders });
        }
      }

      const jsonCachedResponse = (obj) => {
        const body = JSON.stringify(obj);
        if (edgeCacheKey && edgeCache) {
          const cachedResp = new Response(body, {
            status: 200,
            headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=30' }
          });
          if (ctx && ctx.waitUntil) ctx.waitUntil(edgeCache.put(edgeCacheKey, cachedResp));
        }
        return new Response(body, {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json', 'X-SGOU-Cache': 'MISS' }
        });
      };

      try {
        if (action === 'funnel') {
          const tf = urlObj.searchParams.get('timeframe') || urlObj.searchParams.get('period') || 'all';
          const sessCond = getTimeFilter(tf, 's.start_time');
          const evtCond = getTimeFilter(tf, 'e.created_at');

          const row = await env.DB.prepare(`
            WITH sess_steps AS (
              SELECT
                s.session_id,
                MIN(CASE WHEN e.event_type IN ('search', 'search_focused', 'search_hesitation', 'filter_change', 'zero_search') THEN e.id END) AS search_eid,
                MIN(CASE WHEN e.event_type IN ('subject_open', 'view_item', 'programme_open') THEN e.id END) AS inspect_eid,
                MIN(CASE WHEN e.event_type IN ('document_download', 'reader_download', 'reader_open', 'reader_load', 'reader_page_dwell', 'consumption_choice', 'file_download') THEN e.id END) AS complete_eid
              FROM telemetry_sessions s
              LEFT JOIN telemetry_events e ON e.session_id = s.session_id
                AND e.event_type IN ('search', 'search_focused', 'search_hesitation', 'filter_change', 'zero_search', 'subject_open', 'view_item', 'programme_open', 'document_download', 'reader_download', 'reader_open', 'reader_load', 'reader_page_dwell', 'consumption_choice', 'file_download')
                AND (${evtCond})
              WHERE ${sessCond}
              GROUP BY s.session_id
            )
            SELECT
              COUNT(*) AS landing,
              SUM(CASE WHEN search_eid IS NOT NULL THEN 1 ELSE 0 END) AS searched,
              SUM(CASE WHEN search_eid IS NOT NULL AND inspect_eid IS NOT NULL AND inspect_eid >= search_eid THEN 1 ELSE 0 END) AS inspected,
              SUM(CASE WHEN search_eid IS NOT NULL AND inspect_eid IS NOT NULL AND inspect_eid >= search_eid AND complete_eid IS NOT NULL AND complete_eid >= inspect_eid THEN 1 ELSE 0 END) AS completed,
              SUM(CASE WHEN complete_eid IS NOT NULL THEN 1 ELSE 0 END) AS total_completed_any_path,
              SUM(CASE WHEN complete_eid IS NOT NULL AND (search_eid IS NULL OR inspect_eid IS NULL OR inspect_eid < search_eid OR complete_eid < inspect_eid) THEN 1 ELSE 0 END) AS direct_discovery
            FROM sess_steps
          `).first() || {};

          const landing = Number(row.landing) || 0;
          const searched = Number(row.searched) || 0;
          const inspected = Number(row.inspected) || 0;
          const completed = Number(row.completed) || 0;
          const totalCompletedAny = Number(row.total_completed_any_path) || 0;
          const directDiscovery = Number(row.direct_discovery) || 0;

          const pctSearched = landing > 0 ? Math.min(100, Math.round((searched / landing) * 1000) / 10) : 0;
          const pctInspected = searched > 0 ? Math.min(100, Math.round((inspected / searched) * 1000) / 10) : 0;
          const pctCompleted = inspected > 0 ? Math.min(100, Math.round((completed / inspected) * 1000) / 10) : 0;
          const overallConversion = landing > 0 ? Math.min(100, Math.round((completed / landing) * 1000) / 10) : 0;
          const anyPathConversion = landing > 0 ? Math.min(100, Math.round((totalCompletedAny / landing) * 1000) / 10) : 0;

          return jsonCachedResponse({
            funnel: {
              timeframe: tf,
              landing,
              searched,
              inspected,
              completed,
              direct_discovery: directDiscovery,
              total_completed_any_path: totalCompletedAny,
              pct_searched: pctSearched,
              pct_inspected: pctInspected,
              pct_completed: pctCompleted,
              overall_conversion: overallConversion,
              any_path_conversion: anyPathConversion,
              step_1_to_2_drop: landing > 0 ? Math.max(0, Math.round((100 - pctSearched) * 10) / 10) : 0,
              step_2_to_3_drop: searched > 0 ? Math.max(0, Math.round((100 - pctInspected) * 10) / 10) : 0,
              step_3_to_4_drop: inspected > 0 ? Math.max(0, Math.round((100 - pctCompleted) * 10) / 10) : 0
            }
          });
        }
        if (action === 'overview') {
          const tf = urlObj.searchParams.get('timeframe') || urlObj.searchParams.get('period') || 'all';
          const sessCond = getTimeFilter(tf, 'start_time');
          const evtCond = getTimeFilter(tf, 'created_at');
          const zeroCond = getTimeFilter(tf, 'last_searched');
          const rageCond = getTimeFilter(tf, 'last_rage');

          // Consolidated Query 1: Single scan across telemetry_sessions
          const sessAgg = await env.DB.prepare(`
            SELECT
              COUNT(DISTINCT CASE WHEN ${sessCond} THEN session_id END) as total_sessions,
              COUNT(DISTINCT CASE WHEN start_time >= datetime('now', '${IST_OFFSET}', 'start of day', '-330 minutes') THEN session_id END) as today_sessions,
              COUNT(DISTINCT CASE WHEN last_active >= datetime('now', '-3 minutes') THEN session_id END) as live_sessions,
              COUNT(DISTINCT CASE WHEN last_active >= datetime('now', '-3 minutes') AND user_id IS NOT NULL AND user_id != '' THEN user_id END) as live_users,
              COUNT(DISTINCT CASE WHEN is_active = 1 AND ${sessCond} THEN session_id END) as active_sessions,
              COUNT(DISTINCT CASE WHEN user_id IS NOT NULL AND user_id != '' AND ${sessCond} THEN user_id END) as total_users,
              COUNT(DISTINCT CASE WHEN user_id IS NOT NULL AND user_id != '' AND (is_returning = 1 OR visit_count > 1) AND ${sessCond} THEN user_id END) as returning_users,
              COUNT(DISTINCT CASE WHEN is_pwa = 1 AND ${sessCond} THEN session_id END) as pwa_sessions,
              COUNT(DISTINCT CASE WHEN theme = 'dark' AND ${sessCond} THEN session_id END) as dark_theme_sessions,
              COUNT(DISTINCT CASE WHEN theme = 'light' AND ${sessCond} THEN session_id END) as light_theme_sessions
            FROM telemetry_sessions
            WHERE ${sessCond} OR last_active >= datetime('now', '-3 minutes') OR start_time >= datetime('now', '${IST_OFFSET}', 'start of day', '-330 minutes')
          `).first() || {};

          // Consolidated Query 2: Single pass across telemetry_events window
          const evtAgg = await env.DB.prepare(`
            SELECT
              COUNT(*) as total_events,
              SUM(CASE WHEN event_type IN ('document_download', 'reader_download') THEN 1 ELSE 0 END) as total_downloads,
              SUM(CASE WHEN event_type IN ('reader_open', 'reader_load') THEN 1 ELSE 0 END) as total_reads,
              SUM(CASE WHEN event_type = 'rage_click' THEN 1 ELSE 0 END) as rages,
              SUM(CASE WHEN event_type = 'dead_click' THEN 1 ELSE 0 END) as deads,
              SUM(CASE WHEN event_type IN ('reader_error', 'js_error', 'promise_rejection', 'asset_error', 'api_error') THEN 1 ELSE 0 END) as errors,
              SUM(CASE WHEN event_type IN ('ui_lag', 'pdf_slow_load') THEN 1 ELSE 0 END) as lags
            FROM telemetry_events
            WHERE ${evtCond}
          `).first() || {};

          // Consolidated Query 3: Compact ledgers scalar pass
          const ledgerAgg = await env.DB.prepare(`
            SELECT
              (SELECT COUNT(*) FROM zero_search_ledger WHERE ${zeroCond}) as zero_searches_count,
              (SELECT COALESCE(SUM(rage_count), 0) FROM rage_click_ledger WHERE ${rageCond}) as rage_clicks_count,
              (SELECT COUNT(*) FROM feedback_ledger WHERE status = 'new') as feedback_unread
          `).first() || {};
          const anonymousAgg = await env.DB.prepare(`SELECT COALESCE(SUM(event_count), 0) AS total FROM telemetry_aggregate_ledger WHERE ${getTimeFilter(tf, 'day_ist')}`).first() || {};

          // Consolidated Query 4: Bounded latest 1000 study dwell sessions
          const dwellRows = (await env.DB.prepare(`
            SELECT SUM(dwell_seconds) as sess_dwell
            FROM (
              SELECT session_id, dwell_seconds
              FROM reading_dwell_ledger
              WHERE dwell_seconds BETWEEN 1 AND 3600 AND ${evtCond}
              ORDER BY id DESC
              LIMIT 1000
            )
            GROUP BY session_id
            ORDER BY sess_dwell ASC
          `).all()).results || [];
          const dwellValues = dwellRows.map(r => Number(r.sess_dwell) || 0).filter(v => v > 0);
          const avgDwell = dwellValues.length ? Math.round(dwellValues.reduce((a, b) => a + b, 0) / dwellValues.length) : 0;
          const medianDwell = Math.round(calcPercentile(dwellValues, 0.5));

          const totalSess = Number(sessAgg.total_sessions) || 0;
          const totalUsr = Number(sessAgg.total_users) || 0;
          const retUsr = Number(sessAgg.returning_users) || 0;
          const returningRatePct = totalUsr > 0 ? Math.round((retUsr / totalUsr) * 1000) / 10 : 0;
          const rages = Number(evtAgg.rages) || 0;
          const deads = Number(evtAgg.deads) || 0;
          const errors = Number(evtAgg.errors) || 0;
          const lags = Number(evtAgg.lags) || 0;
          const uxHealth = calcUxHealth({ totalSessions: totalSess, rages, deads, errors, lags });

          return jsonCachedResponse({
            overview: {
              total_sessions: totalSess,
              today_sessions: Number(sessAgg.today_sessions) || 0,
              live_sessions: Number(sessAgg.live_sessions) || 0,
              live_users: Number(sessAgg.live_users) || 0,
              active_sessions: Number(sessAgg.active_sessions) || 0,
              total_users: totalUsr,
              returning_users: retUsr,
              returning_rate_pct: returningRatePct,
              zero_searches_count: Number(ledgerAgg.zero_searches_count) || 0,
              rage_clicks_count: Number(ledgerAgg.rage_clicks_count) || 0,
              avg_dwell_seconds: avgDwell,
              median_session_dwell_seconds: medianDwell,
              total_downloads: Number(evtAgg.total_downloads) || 0,
              total_reads: Number(evtAgg.total_reads) || 0,
              pwa_sessions: Number(sessAgg.pwa_sessions) || 0,
              dark_theme_sessions: Number(sessAgg.dark_theme_sessions) || 0,
              light_theme_sessions: Number(sessAgg.light_theme_sessions) || 0,
              total_events: Number(evtAgg.total_events) || 0,
              unlinked_aggregate_events: Number(anonymousAgg.total) || 0,
              feedback_unread: Number(ledgerAgg.feedback_unread) || 0,
              timezone_label: 'IST (UTC+05:30)',
              server_time_iso: new Date().toISOString(),
              friction_index: {
                score: uxHealth.health_score,
                health_score: uxHealth.health_score,
                weighted_rate: uxHealth.weighted_rate,
                status: uxHealth.status,
                rages,
                deads,
                errors,
                lags
              }
            }
          });
        }

        if (action === 'friction_index') {
          const tf = urlObj.searchParams.get('timeframe') || urlObj.searchParams.get('period') || 'all';
          const sessCond = getTimeFilter(tf, 'start_time');
          const evtCond = getTimeFilter(tf, 'created_at');

          const totalSessions = await env.DB.prepare(`SELECT COUNT(DISTINCT session_id) as total FROM telemetry_sessions WHERE ${sessCond}`).first('total') || 0;
          const rages = await env.DB.prepare(`SELECT COUNT(*) as total FROM telemetry_events WHERE event_type = 'rage_click' AND ${evtCond}`).first('total') || 0;
          const deads = await env.DB.prepare(`SELECT COUNT(*) as total FROM telemetry_events WHERE event_type = 'dead_click' AND ${evtCond}`).first('total') || 0;
          const jsErrors = await env.DB.prepare(`SELECT COUNT(*) as total FROM telemetry_events WHERE event_type IN ('reader_error', 'js_error', 'promise_rejection', 'asset_error', 'api_error') AND ${evtCond}`).first('total') || 0;
          const lags = await env.DB.prepare(`SELECT COUNT(*) as total FROM telemetry_events WHERE event_type IN ('ui_lag', 'pdf_slow_load') AND ${evtCond}`).first('total') || 0;

          const ux = calcUxHealth({ totalSessions, rages, deads, errors: jsErrors, lags });
          let recommendation = 'UX Health is strong. Zero critical errors, UI lag spikes, or click friction detected.';
          if (ux.status === 'ELEVATED') {
            recommendation = 'UX Health degraded. Inspect top errors, slow PDF loads, and rage targets below.';
          } else if (ux.status === 'MODERATE') {
            recommendation = 'Moderate friction or lag detected. Review dead clicks and UI long-task frames.';
          }

          const topRageTargets = (await env.DB.prepare(`
            SELECT element_selector, text_sample, rage_count, last_rage
            FROM rage_click_ledger
            ORDER BY rage_count DESC
            LIMIT 10
          `).all()).results || [];

          return new Response(JSON.stringify({
            friction: {
              timeframe: tf,
              score: ux.health_score,
              health_score: ux.health_score,
              weighted_rate: ux.weighted_rate,
              status: ux.status,
              total_sessions: totalSessions,
              rage_clicks: rages,
              dead_clicks: deads,
              js_errors: jsErrors,
              lags,
              recommendation,
              top_targets: topRageTargets
            }
          }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
        }

        if (action === 'search_clustering') {
          const rawZeros = (await env.DB.prepare(`
            SELECT query, category, hit_count, last_searched
            FROM zero_search_ledger
            ORDER BY hit_count DESC
          `).all()).results || [];

          const clusters = {
            course_codes: [],
            semesters: [],
            topics: []
          };

          const codeRegex = /^[a-z]{2,5}\s*\d{2,4}|bca|bba|mca|mcom|bsc|msc|ba\s|ma\s/i;
          const semRegex = /sem(ester)?\s*[1-6]|s[1-6]\b/i;

          rawZeros.forEach(z => {
            const q = (z.query || '').trim();
            if (semRegex.test(q)) {
              clusters.semesters.push(z);
            } else if (codeRegex.test(q)) {
              clusters.course_codes.push(z);
            } else {
              clusters.topics.push(z);
            }
          });

          const totalZeros = rawZeros.reduce((sum, item) => sum + (item.hit_count || 1), 0);

          return new Response(JSON.stringify({
            clustering: {
              total_unmet_attempts: totalZeros,
              unique_unmet_queries: rawZeros.length,
              clusters: {
                course_codes: {
                  count: clusters.course_codes.length,
                  total_hits: clusters.course_codes.reduce((a, b) => a + (b.hit_count || 1), 0),
                  items: clusters.course_codes.slice(0, 15),
                  recommendation: 'Map alternative course codes and semester aliases into syllabus catalog.'
                },
                semesters: {
                  count: clusters.semesters.length,
                  total_hits: clusters.semesters.reduce((a, b) => a + (b.hit_count || 1), 0),
                  items: clusters.semesters.slice(0, 15),
                  recommendation: 'Enable direct semester chip filtering from quick search suggestions.'
                },
                topics: {
                  count: clusters.topics.length,
                  total_hits: clusters.topics.reduce((a, b) => a + (b.hit_count || 1), 0),
                  items: clusters.topics.slice(0, 15),
                  recommendation: 'Verify if missing textbooks exist in university archives for ingestion.'
                }
              }
            }
          }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
        }

        if (action === 'geo') {
          const tf = urlObj.searchParams.get('timeframe') || urlObj.searchParams.get('period') || 'all';
          const sessCond = getTimeFilter(tf, 'start_time');
          const { results } = await env.DB.prepare(`
            SELECT region, city, COUNT(*) as count
            FROM telemetry_sessions
            WHERE ${sessCond}
            GROUP BY region, city
            ORDER BY count DESC
            LIMIT 15
          `).all();
          return new Response(JSON.stringify({ geo: results }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
        }

        if (action === 'zero_searches') {
          const tf = urlObj.searchParams.get('timeframe') || urlObj.searchParams.get('period') || 'all';
          const zeroCond = getTimeFilter(tf, 'last_searched');
          const { results } = await env.DB.prepare(`
            SELECT query, category, hit_count, last_searched
            FROM zero_search_ledger
            WHERE ${zeroCond}
            ORDER BY hit_count DESC
            LIMIT 50
          `).all();
          return new Response(JSON.stringify({ zero_searches: results }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
        }

        if (action === 'frictions') {
          const tf = urlObj.searchParams.get('timeframe') || urlObj.searchParams.get('period') || 'all';
          const rageCond = getTimeFilter(tf, 'last_rage');
          const { results } = await env.DB.prepare(`
            SELECT element_selector, text_sample, rage_count, last_rage
            FROM rage_click_ledger
            WHERE ${rageCond}
            ORDER BY rage_count DESC
            LIMIT 30
          `).all();
          return new Response(JSON.stringify({ rage_clicks: results }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
        }

        if (action === 'devices') {
          const tf = urlObj.searchParams.get('timeframe') || urlObj.searchParams.get('period') || 'all';
          const sessCond = getTimeFilter(tf, 'start_time');
          const devices = await env.DB.prepare(`
            SELECT device_type, COUNT(*) as count
            FROM telemetry_sessions
            WHERE ${sessCond}
            GROUP BY device_type
          `).all();
          const networks = await env.DB.prepare(`
            SELECT network_type, COUNT(*) as count
            FROM telemetry_sessions
            WHERE ${sessCond}
            GROUP BY network_type
          `).all();
          return new Response(JSON.stringify({ devices: devices.results, networks: networks.results }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
        }

        if (action === 'realtime') {
          const liveSessions = (await env.DB.prepare("SELECT COUNT(DISTINCT session_id) as total FROM telemetry_sessions WHERE last_active >= datetime('now', '-3 minutes')").first('total')) || 0;
          const liveUsers = (await env.DB.prepare("SELECT COUNT(DISTINCT user_id) as total FROM telemetry_sessions WHERE last_active >= datetime('now', '-3 minutes') AND user_id IS NOT NULL AND user_id != ''").first('total')) || 0;
          const active30m = (await env.DB.prepare("SELECT COUNT(DISTINCT session_id) as total FROM telemetry_sessions WHERE last_active >= datetime('now', '-30 minutes')").first('total')) || 0;
          const topPages = (await env.DB.prepare("SELECT page_url, COUNT(*) as hits FROM telemetry_events WHERE created_at >= datetime('now', '-30 minutes') GROUP BY page_url ORDER BY hits DESC LIMIT 5").all()).results || [];
          return new Response(JSON.stringify({ realtime: { live_sessions: liveSessions, active_5m: liveSessions, active_30m: active30m, live_users: liveUsers, top_pages: topPages } }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
        }

        if (action === 'users') {
          const q = (urlObj.searchParams.get('q') || '').trim();
          const healthFilter = (urlObj.searchParams.get('filter') || 'all').toLowerCase();

          const userSummary = await env.DB.prepare(`
            SELECT
              (SELECT COUNT(*) FROM telemetry_users) as total_users,
              (SELECT COUNT(*) FROM telemetry_users WHERE total_sessions > 1) as returning_users,
              (SELECT COUNT(*) FROM telemetry_users WHERE total_sessions = 1) as new_users,
              (SELECT COALESCE(SUM(total_downloads), 0) FROM telemetry_users) as total_user_downloads,
              (SELECT COALESCE(SUM(total_reads), 0) FROM telemetry_users) as total_user_reads
          `).first();
          const topCohorts = (await env.DB.prepare(`
            SELECT total_sessions, COUNT(*) as user_count
            FROM telemetry_users
            GROUP BY total_sessions
            ORDER BY total_sessions ASC
            LIMIT 10
          `).all()).results || [];

          const whereParts = ['1=1'];
          const bindArgs = [];
          if (q) {
            whereParts.push('(user_id LIKE ? OR city LIKE ? OR region LIKE ? OR device_type LIKE ?)');
            const pat = `%${q}%`;
            bindArgs.push(pat, pat, pat, pat);
          }
          if (healthFilter === 'errored') whereParts.push('total_errors > 0');
          else if (healthFilter === 'laggy') whereParts.push('(total_lags > 0 OR total_rages > 0)');
          else if (healthFilter === 'returning') whereParts.push('total_sessions > 1');

          const listSql = `
            SELECT
              user_id,
              COALESCE(strftime('%Y-%m-%dT%H:%M:%SZ', first_seen), first_seen) as first_seen,
              COALESCE(strftime('%Y-%m-%dT%H:%M:%SZ', last_seen), last_seen) as last_seen,
              total_sessions,
              total_downloads,
              total_reads,
              country,
              region,
              city,
              device_type,
              COALESCE(total_events, 0) as events_count,
              COALESCE(total_errors, 0) as error_count,
              COALESCE(total_lags, 0) as lag_count,
              COALESCE(total_rages, 0) as rage_count,
              COALESCE(total_dwell_sec, 0) as total_dwell_sec
            FROM telemetry_users
            WHERE ${whereParts.join(' AND ')}
            ORDER BY last_seen DESC
            LIMIT 100
          `;
          const rawListStmt = env.DB.prepare(listSql);
          const rawList = (bindArgs.length ? await rawListStmt.bind(...bindArgs).all() : await rawListStmt.all()).results || [];

          const usersList = rawList.map(u => {
            const errCount = Number(u.error_count) || 0;
            const lagCount = Number(u.lag_count) || 0;
            const rageCount = Number(u.rage_count) || 0;
            let healthStatus = 'Healthy';
            if (errCount > 0) healthStatus = 'Errored';
            else if (lagCount > 0 || rageCount > 0) healthStatus = 'Slow / Lag';
            return { ...u, error_count: errCount, lag_count: lagCount, rage_count: rageCount, health_status: healthStatus };
          });

          return jsonCachedResponse({ users: { summary: userSummary, cohorts: topCohorts, list: usersList } });
        }

        if (action === 'user_timeline') {
          const uid = (urlObj.searchParams.get('uid') || '').trim();
          if (!uid) {
            return new Response(JSON.stringify({ error: 'Missing uid query parameter' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
          }

          const userRow = await env.DB.prepare(`
            SELECT user_id, total_sessions, total_downloads, total_reads, country, region, city, device_type,
                   COALESCE(total_errors, 0) as total_errors, COALESCE(total_lags, 0) as total_lags, COALESCE(total_dwell_sec, 0) as total_dwell_sec,
                   COALESCE(strftime('%Y-%m-%dT%H:%M:%SZ', first_seen), first_seen) as first_seen,
                   COALESCE(strftime('%Y-%m-%dT%H:%M:%SZ', last_seen), last_seen) as last_seen
            FROM telemetry_users
            WHERE user_id = ?
          `).bind(uid).first();

          const sessions = (await env.DB.prepare(`
            SELECT session_id, device_type, network_type, ram_gb, cpu_cores, is_pwa, theme,
                   COALESCE(strftime('%Y-%m-%dT%H:%M:%SZ', start_time), start_time) as start_time,
                   COALESCE(strftime('%Y-%m-%dT%H:%M:%SZ', last_active), last_active) as last_active
            FROM telemetry_sessions
            WHERE user_id = ?
            ORDER BY start_time DESC
            LIMIT 20
          `).bind(uid).all()).results || [];

          // Direct indexed seek on idx_evt_uid_id (no JOIN / COALESCE full scan)
          let rawEvents = (await env.DB.prepare(`
            SELECT id, session_id, event_type, page_url, time_offset_ms, selector, text_snippet, details_json,
                   COALESCE(strftime('%Y-%m-%dT%H:%M:%SZ', created_at), created_at) as created_at
            FROM telemetry_events
            WHERE user_id = ?
            ORDER BY id DESC
            LIMIT 200
          `).bind(uid).all()).results || [];
          if (!rawEvents.length && sessions.length) {
            const sIds = sessions.slice(0, 10).map(s => `'${String(s.session_id).replace(/'/g, "''")}'`).join(',');
            rawEvents = (await env.DB.prepare(`
              SELECT id, session_id, event_type, page_url, time_offset_ms, selector, text_snippet, details_json,
                     COALESCE(strftime('%Y-%m-%dT%H:%M:%SZ', created_at), created_at) as created_at
              FROM telemetry_events
              WHERE session_id IN (${sIds})
              ORDER BY id DESC
              LIMIT 200
            `).all()).results || [];
          }
          rawEvents.reverse();

          const timeline = rawEvents.map(e => {
            let details = {};
            try { details = JSON.parse(e.details_json || '{}'); } catch (_) {}
            return { ...e, details };
          });

          return new Response(JSON.stringify({
            user: userRow || { user_id: uid, total_sessions: sessions.length },
            sessions,
            timeline
          }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
        }

        if (action === 'timeseries') {
          const daily = (await env.DB.prepare(`SELECT date(start_time, '${IST_OFFSET}') as date_label, COUNT(DISTINCT session_id) as sessions FROM telemetry_sessions GROUP BY date_label ORDER BY date_label DESC LIMIT 14`).all()).results || [];
          const hourlyToday = (await env.DB.prepare(`SELECT strftime('%H:00', datetime(start_time, '${IST_OFFSET}')) as hour_label, COUNT(DISTINCT session_id) as sessions FROM telemetry_sessions WHERE start_time >= datetime('now', '${IST_OFFSET}', 'start of day', '-330 minutes') GROUP BY hour_label ORDER BY hour_label ASC`).all()).results || [];
          return jsonCachedResponse({ timeseries: { timezone: 'IST', daily: daily.reverse(), hourly: hourlyToday } });
        }

        if (action === 'heatmatrix') {
          const matrix = (await env.DB.prepare(`SELECT cast(strftime('%w', datetime(start_time, '${IST_OFFSET}')) as integer) as day_of_week, case when cast(strftime('%H', datetime(start_time, '${IST_OFFSET}')) as integer) between 6 and 11 then 'Morning' when cast(strftime('%H', datetime(start_time, '${IST_OFFSET}')) as integer) between 12 and 16 then 'Afternoon' when cast(strftime('%H', datetime(start_time, '${IST_OFFSET}')) as integer) between 17 and 21 then 'Evening' else 'Night' end as time_block, COUNT(*) as session_count FROM telemetry_sessions GROUP BY day_of_week, time_block`).all()).results || [];
          return jsonCachedResponse({ heatmatrix: matrix });
        }

        if (action === 'comparison') {
          const period = (urlObj.searchParams.get('period') || 'today').toLowerCase();
          const istTodayStart = `datetime('now', '${IST_OFFSET}', 'start of day', '-330 minutes')`;
          const istYesterdayStart = `datetime('now', '${IST_OFFSET}', 'start of day', '-1 day', '-330 minutes')`;
          const istYesterdayMatchedEnd = `datetime(${istYesterdayStart}, '+' || CAST(MAX(1, ROUND((julianday('now') - julianday(${istTodayStart})) * 86400)) AS INTEGER) || ' seconds')`;

          let curStart = istTodayStart;
          let curEnd = "datetime('now', '+1 minute')";
          let prevStart = istYesterdayStart;
          let prevEnd = istYesterdayMatchedEnd;

          if (period === '24h') {
            curStart = "datetime('now', '-24 hours')";
            prevStart = "datetime('now', '-48 hours')";
            prevEnd = "datetime('now', '-24 hours')";
          } else if (period === '7d') {
            curStart = `datetime('now', '${IST_OFFSET}', 'start of day', '-6 days', '-330 minutes')`;
            prevStart = `datetime('now', '${IST_OFFSET}', 'start of day', '-13 days', '-330 minutes')`;
            prevEnd = curStart;
          } else if (period === '30d' || period === 'all') {
            curStart = `datetime('now', '${IST_OFFSET}', 'start of day', '-29 days', '-330 minutes')`;
            prevStart = `datetime('now', '${IST_OFFSET}', 'start of day', '-59 days', '-330 minutes')`;
            prevEnd = curStart;
          }

          const sessComp = await env.DB.prepare(`
            SELECT
              COUNT(DISTINCT CASE WHEN start_time >= ${curStart} THEN session_id END) as cur_sessions,
              COUNT(DISTINCT CASE WHEN start_time >= ${prevStart} AND start_time < ${prevEnd} THEN session_id END) as prev_sessions
            FROM telemetry_sessions
            WHERE start_time >= ${prevStart}
          `).first() || {};

          const evtComp = await env.DB.prepare(`
            SELECT
              SUM(CASE WHEN created_at >= ${curStart} AND event_type IN ('search', 'zero_search') THEN 1 ELSE 0 END) as cur_searches,
              SUM(CASE WHEN created_at >= ${prevStart} AND created_at < ${prevEnd} AND event_type IN ('search', 'zero_search') THEN 1 ELSE 0 END) as prev_searches,
              SUM(CASE WHEN created_at >= ${curStart} AND event_type = 'rage_click' THEN 1 ELSE 0 END) as cur_rages,
              SUM(CASE WHEN created_at >= ${prevStart} AND created_at < ${prevEnd} AND event_type = 'rage_click' THEN 1 ELSE 0 END) as prev_rages,
              SUM(CASE WHEN created_at >= ${curStart} AND event_type IN ('document_download', 'reader_download') THEN 1 ELSE 0 END) as cur_downloads,
              SUM(CASE WHEN created_at >= ${prevStart} AND created_at < ${prevEnd} AND event_type IN ('document_download', 'reader_download') THEN 1 ELSE 0 END) as prev_downloads
            FROM telemetry_events
            WHERE created_at >= ${prevStart} AND event_type IN ('search', 'zero_search', 'rage_click', 'document_download', 'reader_download')
          `).first() || {};

          const calcMetric = (cur, prev) => {
            const c = Number(cur) || 0;
            const p = Number(prev) || 0;
            return { current: c, previous: p, comparable: p > 0, delta_pct: p > 0 ? Math.round(((c - p) / p) * 100) : null };
          };

          return jsonCachedResponse({
            period,
            metrics: {
              sessions: calcMetric(sessComp.cur_sessions, sessComp.prev_sessions),
              searches: calcMetric(evtComp.cur_searches, evtComp.prev_searches),
              rage_clicks: calcMetric(evtComp.cur_rages, evtComp.prev_rages),
              downloads: calcMetric(evtComp.cur_downloads, evtComp.prev_downloads)
            }
          });
        }

        if (action === 'possibilities') {
          const possibilities = [];
          const topRage = await env.DB.prepare('SELECT element_selector, text_sample, rage_count FROM rage_click_ledger ORDER BY rage_count DESC LIMIT 5').all();
          (topRage.results || []).forEach(item => {
            if (item.rage_count >= 1) {
              possibilities.push({
                category: 'UI/UX Friction',
                severity: item.rage_count >= 10 ? 'HIGH' : 'MEDIUM',
                target: item.element_selector,
                evidence: `${item.rage_count} rage clicks logged on "${item.text_sample || item.element_selector}".`,
                recommendation: `Inspect click listener and visual feedback on ${item.element_selector}.`,
                potential_gain: 'Reduces student cognitive friction and eliminates click dead-ends.'
              });
            }
          });

          const topZeros = await env.DB.prepare('SELECT query, category, hit_count FROM zero_search_ledger ORDER BY hit_count DESC LIMIT 5').all();
          if ((topZeros.results || []).length > 0) {
            const queriesList = topZeros.results.map(z => `"${z.query}" (${z.hit_count} hits)`).join(', ');
            possibilities.push({
              category: 'Syllabus Demand & Search Gap',
              severity: topZeros.results[0].hit_count >= 5 ? 'HIGH' : 'MEDIUM',
              target: 'Course Index & Search Aliases',
              evidence: `Students repeatedly searched for missing content: ${queriesList}.`,
              recommendation: 'Map alternative search synonyms in js/config.js or prioritize scraping/ingesting new materials for these topics.',
              potential_gain: `Instantly resolves unmet search queries for student search sessions.`
            });
          }

          const lowEndCount = await env.DB.prepare("SELECT COUNT(*) as total FROM telemetry_sessions WHERE ram_gb <= 4 OR device_type = 'mobile'").first('total') || 0;
          const totalSessions = await env.DB.prepare('SELECT COUNT(*) as total FROM telemetry_sessions').first('total') || 1;
          const lowEndPct = Math.round((lowEndCount / totalSessions) * 100);

          if (lowEndPct >= 30) {
            possibilities.push({
              category: 'Mobile / Low-RAM Optimization',
              severity: 'MEDIUM',
              target: 'Canvas PDF Reader & Asset Delivery',
              evidence: `${lowEndPct}% of student sessions run on mobile devices or hardware with <= 4GB RAM.`,
              recommendation: 'Cap getOptimalRasterScale() at 1.0x on low-memory smartphones and enforce canvas buffer cleanup on page change.',
              potential_gain: 'Eliminates mobile browser tab crashes and reduces canvas memory overhead by ~45%.'
            });
          }

          return new Response(JSON.stringify({
            possibilities,
            total_analyzed: possibilities.length,
            generated_at: new Date().toISOString()
          }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
        }

        if (action === 'export') {
          const format = (urlObj.searchParams.get('format') || 'json').toLowerCase();
          const tf = urlObj.searchParams.get('timeframe') || urlObj.searchParams.get('period') || 'all';
          const section = (urlObj.searchParams.get('section') || 'all').toLowerCase();
          const sessCond = getTimeFilter(tf, 'start_time');
          const evtCond = getTimeFilter(tf, 'created_at');

          const csvSafe = (val) => {
            let s = String(val == null ? '' : val).replace(/"/g, '""');
            if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
            return `"${s}"`;
          };

          const [sessAgg, evtAgg, usersRows, progRows, zeroRows, rageRows, uiAttRows, perfRows, errRows, fbRows, monRows, partnerRows, recentRows] = await Promise.all([
            env.DB.prepare(`SELECT COUNT(DISTINCT session_id) as total_sessions, COUNT(DISTINCT CASE WHEN user_id IS NOT NULL AND user_id != '' THEN user_id END) as total_users, COUNT(DISTINCT CASE WHEN is_returning = 1 OR visit_count > 1 THEN user_id END) as returning_users, COUNT(DISTINCT CASE WHEN is_pwa = 1 THEN session_id END) as pwa_sessions, SUM(CASE WHEN device_type = 'mobile' THEN 1 ELSE 0 END) as mobile_sessions, SUM(CASE WHEN ram_gb <= 4 THEN 1 ELSE 0 END) as low_ram_sessions FROM telemetry_sessions WHERE ${sessCond}`).first(),
            env.DB.prepare(`SELECT COUNT(*) as total_events, SUM(CASE WHEN event_type IN ('document_download', 'reader_download') THEN 1 ELSE 0 END) as downloads, SUM(CASE WHEN event_type IN ('reader_open', 'reader_load') THEN 1 ELSE 0 END) as reads, SUM(CASE WHEN event_type IN ('reader_error', 'js_error', 'promise_rejection', 'asset_error', 'api_error') THEN 1 ELSE 0 END) as errors, SUM(CASE WHEN event_type IN ('ui_lag', 'pdf_slow_load') THEN 1 ELSE 0 END) as lags FROM telemetry_events WHERE ${evtCond}`).first(),
            env.DB.prepare('SELECT user_id, first_seen, last_seen, total_sessions, total_reads, total_downloads, total_events, total_errors, total_lags, total_rages, total_dwell_sec, region, city, device_type FROM telemetry_users ORDER BY last_seen DESC LIMIT 200').all(),
            env.DB.prepare('SELECT programme, level_tier, session_count, read_count, download_count, search_count, ROUND(total_dwell_sec / 3600.0, 2) as total_read_hours FROM programme_ledger ORDER BY session_count DESC LIMIT 30').all(),
            env.DB.prepare('SELECT query, category, hit_count, last_searched FROM zero_search_ledger ORDER BY hit_count DESC LIMIT 100').all(),
            env.DB.prepare('SELECT element_selector, text_sample, rage_count, last_rage FROM rage_click_ledger ORDER BY rage_count DESC LIMIT 50').all(),
            env.DB.prepare('SELECT selector, zone, text_sample, click_count, ROUND(x_sum / MAX(1, samples), 1) as avg_x_pct, ROUND(y_sum / MAX(1, samples), 1) as avg_y_pct, last_clicked FROM ui_attention_ledger ORDER BY click_count DESC LIMIT 50').all(),
            env.DB.prepare(`SELECT details_json FROM telemetry_events WHERE event_type = 'reader_load' AND ${evtCond} ORDER BY id DESC LIMIT 200`).all(),
            env.DB.prepare(`SELECT id, user_id, event_type, page_url, details_json, created_at FROM telemetry_events WHERE event_type IN ('reader_error', 'js_error', 'promise_rejection', 'asset_error', 'api_error', 'pdf_slow_load', 'ui_lag', 'not_found_hit') AND ${evtCond} ORDER BY id DESC LIMIT 100`).all(),
            env.DB.prepare('SELECT id, kind, category, sentiment, message, doc_spec, doc_title, status, created_at FROM feedback_ledger ORDER BY id DESC LIMIT 100').all(),
            env.DB.prepare(`SELECT session_id, event_type, details_json FROM telemetry_events WHERE event_type LIKE 'support_%' AND ${evtCond} ORDER BY id DESC LIMIT 300`).all(),
            env.DB.prepare(`SELECT COALESCE(json_extract(details_json, '$.org'), json_extract(details_json, '$.brand_name')) as brand_name, COALESCE(json_extract(details_json, '$.tier'), json_extract(details_json, '$.category')) as category, json_extract(details_json, '$.district') as district, COALESCE(json_extract(details_json, '$.channel'), json_extract(details_json, '$.contact')) as contact, created_at FROM telemetry_events WHERE event_type = 'partner_inquiry' ORDER BY id DESC LIMIT 30`).all(),
            env.DB.prepare(`SELECT id, user_id, session_id, event_type, page_url, selector, details_json, created_at FROM telemetry_events WHERE ${evtCond} ORDER BY id DESC LIMIT 200`).all()
          ]);

          const latencies = [];
          (perfRows.results || []).forEach(r => { try { const d = JSON.parse(r.details_json || '{}'); if (typeof d.first_page_ms === 'number' && d.first_page_ms > 0) latencies.push(d.first_page_ms); } catch (_) {} });
          latencies.sort((a, b) => a - b);

          const monSess = new Set();
          const monPaid = new Map();
          (monRows.results || []).forEach(r => {
            let d = {};
            try { d = JSON.parse(r.details_json || '{}'); } catch (_) {}
            const sk = r.session_id || 'anon';
            if (r.event_type === 'support_modal_open') monSess.add(sk);
            if (r.event_type === 'support_upi_click' || r.event_type === 'support_copy_upi' || r.event_type === 'support_qr_download') {
              monPaid.set(sk, Math.max(monPaid.get(sk) || 0, Number(d.amount) || 25));
            }
          });
          let grossInr = 0;
          for (const v of monPaid.values()) grossInr += v;

          const snapshot = {
            export_timestamp: new Date().toISOString(),
            platform: 'SGOU Scholar Analytics (Cloudflare D1)',
            timeframe: tf,
            section,
            timezone: 'IST (UTC+05:30)',
            overview: {
              ...(sessAgg || {}),
              ...(evtAgg || {}),
              first_page_p50_ms: Math.round(calcPercentile(latencies, 0.5)),
              first_page_p95_ms: Math.round(calcPercentile(latencies, 0.95)),
              support_impressions: monSess.size,
              support_unique_intents: monPaid.size,
              support_gross_intent_inr: grossInr
            },
            users: usersRows.results || [],
            programme_leaderboard: progRows.results || [],
            zero_searches: zeroRows.results || [],
            frictions: rageRows.results || [],
            ui_attention: uiAttRows.results || [],
            errors_and_lags: (errRows.results || []).map(e => ({ ...e, details: (() => { try { return JSON.parse(e.details_json || '{}'); } catch (_) { return {}; } })() })),
            feedback: fbRows.results || [],
            partner_inquiries: partnerRows.results || [],
            recent_events: recentRows.results || []
          };

          if (format === 'json') {
            const payload = section === 'all' ? snapshot : {
              export_timestamp: snapshot.export_timestamp,
              timeframe: tf,
              section,
              overview: snapshot.overview,
              ...(section === 'users' ? { users: snapshot.users } : {}),
              ...(section === 'demand' ? { programme_leaderboard: snapshot.programme_leaderboard, zero_searches: snapshot.zero_searches } : {}),
              ...(section === 'perf' ? { errors_and_lags: snapshot.errors_and_lags } : {}),
              ...(section === 'friction' ? { frictions: snapshot.frictions, ui_attention: snapshot.ui_attention } : {}),
              ...(section === 'feedback' ? { feedback: snapshot.feedback } : {}),
              ...(section === 'monetization' ? { partner_inquiries: snapshot.partner_inquiries } : {}),
              ...(section === 'events' ? { recent_events: snapshot.recent_events } : {})
            };
            return new Response(JSON.stringify(payload, null, 2), {
              status: 200,
              headers: {
                ...corsHeaders,
                'Content-Type': 'application/json; charset=utf-8',
                'Content-Disposition': `attachment; filename="sgou_export_${section}_${tf}_${Date.now()}.json"`
              }
            });
          }

          if (format === 'csv') {
            let csv = `--- OVERVIEW (${tf.toUpperCase()} · IST) ---\r\nTotal Sessions,Tracked Users,Returning Users,Reads,Downloads,Errors,Lags,PDF p50 ms,PDF p95 ms,Support Intent INR\r\n`;
            csv += `${snapshot.overview.total_sessions || 0},${snapshot.overview.total_users || 0},${snapshot.overview.returning_users || 0},${snapshot.overview.reads || 0},${snapshot.overview.downloads || 0},${snapshot.overview.errors || 0},${snapshot.overview.lags || 0},${snapshot.overview.first_page_p50_ms},${snapshot.overview.first_page_p95_ms},${grossInr}\r\n`;

            csv += '\r\n--- TRACKED USERS & HEALTH ---\r\nUser ID,Location,Device,Sessions,Reads,Downloads,Dwell Sec,Errors,Lags,Rage Clicks,Last Seen\r\n';
            snapshot.users.forEach(u => {
              csv += `${csvSafe(u.user_id)},${csvSafe([u.city, u.region].filter(Boolean).join(', '))},${csvSafe(u.device_type)},${u.total_sessions || 1},${u.total_reads || 0},${u.total_downloads || 0},${u.total_dwell_sec || 0},${u.total_errors || 0},${u.total_lags || 0},${u.total_rages || 0},${csvSafe(u.last_seen)}\r\n`;
            });

            csv += '\r\n--- PROGRAMME DEMAND LEADERBOARD ---\r\nProgramme,Tier,Sessions,Reads,Downloads,Read Hours\r\n';
            snapshot.programme_leaderboard.forEach(p => {
              csv += `${csvSafe(p.programme)},${csvSafe(p.level_tier || 'UG')},${p.session_count || 0},${p.read_count || 0},${p.download_count || 0},${p.total_read_hours || 0}\r\n`;
            });

            csv += '\r\n--- ZERO SEARCH LEDGER ---\r\nQuery,Category,Hit Count,Last Searched\r\n';
            snapshot.zero_searches.forEach(z => {
              csv += `${csvSafe(z.query)},${csvSafe(z.category || 'ALL')},${z.hit_count || 1},${csvSafe(z.last_searched)}\r\n`;
            });

            csv += '\r\n--- FRICTION RAGE CLICK LEDGER ---\r\nSelector,Text Snippet,Rage Count,Last Rage\r\n';
            snapshot.frictions.forEach(f => {
              csv += `${csvSafe(f.element_selector)},${csvSafe(f.text_sample)},${f.rage_count || 1},${csvSafe(f.last_rage)}\r\n`;
            });

            csv += '\r\n--- UI ATTENTION HOTSPOTS ---\r\nSelector,Zone,Text Sample,Clicks,Avg X%,Avg Y%,Last Clicked\r\n';
            snapshot.ui_attention.forEach(u => {
              csv += `${csvSafe(u.selector)},${csvSafe(u.zone)},${csvSafe(u.text_sample)},${u.click_count || 0},${u.avg_x_pct || 50},${u.avg_y_pct || 50},${csvSafe(u.last_clicked)}\r\n`;
            });

            csv += '\r\n--- PARTNER INQUIRIES ---\r\nOrganization,Category,District,Contact,Date\r\n';
            snapshot.partner_inquiries.forEach(p => {
              csv += `${csvSafe(p.brand_name)},${csvSafe(p.category)},${csvSafe(p.district)},${csvSafe(p.contact)},${csvSafe(p.created_at)}\r\n`;
            });

            csv += '\r\n--- ERRORS & LAGS ---\r\nTime,Type,User ID,URL,Details\r\n';
            snapshot.errors_and_lags.forEach(er => {
              csv += `${csvSafe(er.created_at)},${csvSafe(er.event_type)},${csvSafe(er.user_id)},${csvSafe(er.page_url)},${csvSafe(er.details_json)}\r\n`;
            });

            csv += '\r\n--- STUDENT FEEDBACK INBOX ---\r\nTime,Kind,Category,Status,Doc,Message\r\n';
            snapshot.feedback.forEach(fb => {
              csv += `${csvSafe(fb.created_at)},${csvSafe(fb.kind)},${csvSafe(fb.category)},${csvSafe(fb.status)},${csvSafe(fb.doc_title)},${csvSafe(fb.message)}\r\n`;
            });

            return new Response(csv, {
              status: 200,
              headers: {
                ...corsHeaders,
                'Content-Type': 'text/csv; charset=utf-8',
                'Content-Disposition': `attachment; filename="sgou_export_${tf}_${Date.now()}.csv"`
              }
            });
          }

          if (format === 'ai_prompt') {
            const ov = snapshot.overview;
            const mobPct = Math.round(((ov.mobile_sessions || 0) / Math.max(1, ov.total_sessions || 1)) * 100);
            const errUsers = snapshot.users.filter(u => (u.total_errors || 0) > 0 || (u.total_lags || 0) > 0);
            const parts = [];
            parts.push(`# SGOU Scholar — AI UX Optimization Brief (${section.toUpperCase()} · ${tf.toUpperCase()})`);
            parts.push(`Generated: ${snapshot.export_timestamp} | Timezone: IST (UTC+05:30)\n`);

            if (section === 'all' || section === 'overview') {
              parts.push(`## Overview & Platform Reach\n- Sessions: ${ov.total_sessions || 0} (${ov.total_users || 0} tracked users, ${ov.returning_users || 0} returning, ${mobPct}% mobile, ${ov.pwa_sessions || 0} PWA)\n- Core Actions: ${ov.reads || 0} reads, ${ov.downloads || 0} downloads, ${ov.errors || 0} errors, ${ov.lags || 0} lag alerts\n- Focus files: \`src/main.ts\`, \`src/screens/home.ts\`, \`src/pwa/updates.ts\`, \`sw.js\``);
            }
            if (section === 'all' || section === 'users') {
              parts.push(`## Users & Issue Flows\n- Tracked users: ${snapshot.users.length}, Affected users (errors/lags): ${errUsers.length}\n` +
                (errUsers.slice(0, 6).map((u, i) => `${i + 1}. \`${u.user_id}\` (${u.city || 'Unknown'}, ${u.device_type}): ${u.total_errors} err, ${u.total_lags} lag, ${u.total_rages} rage`).join('\n') || '- No errored user flows recorded.') +
                `\n- Focus files: \`src/main.ts\`, \`src/telemetry/analytics.ts\`, \`src/router/routes.ts\``);
            }
            if (section === 'all' || section === 'demand') {
              parts.push(`## Syllabus Demand & Unmet Searches\n` +
                (snapshot.zero_searches.slice(0, 8).map((z, i) => `${i + 1}. Zero-search \`${z.query}\` [${z.category}] — ${z.hit_count} hits`).join('\n') || '- No zero searches recorded.') +
                `\n- Top Programmes:\n` +
                (snapshot.programme_leaderboard.slice(0, 5).map(p => `  - ${p.programme} (${p.level_tier || 'UG'}): ${p.session_count} sessions, ${p.total_read_hours || 0}h read, ${p.download_count} saves`).join('\n') || '  - None recorded.') +
                `\n- Focus files: \`src/screens/search.ts\`, \`data/sgou_slm_data.json\`, \`data/pyq_overrides.json\``);
            }
            if (section === 'all' || section === 'perf') {
              parts.push(`## Reader Performance & Runtime Errors\n- PDF First-Page Latency: p50=${ov.first_page_p50_ms}ms, p95=${ov.first_page_p95_ms}ms | Errors=${ov.errors || 0} | Lags=${ov.lags || 0}\n` +
                (snapshot.errors_and_lags.slice(0, 6).map((er, i) => `${i + 1}. [${er.event_type}] ${er.page_url} — ${String(er.details?.message || er.details_json || '').slice(0, 120)}`).join('\n') || '- Zero runtime or PDF errors.') +
                `\n- Focus files: \`src/reader/pdf-engine.ts\`, \`src/reader/reader-view.ts\`, \`cloudflare-worker/worker.js\`, \`sw.js\``);
            }
            if (section === 'all' || section === 'friction') {
              parts.push(`## UX Friction & Rage Clicks\n` +
                (snapshot.frictions.slice(0, 8).map((f, i) => `${i + 1}. \`${f.element_selector}\` ("${f.text_sample || ''}") — ${f.rage_count} rage clicks`).join('\n') || '- Zero rage clicks.') +
                `\n- Focus files: \`src/styles/app.css\`, \`src/ui/dialog.ts\`, \`src/ui/shell.ts\``);
            }
            if (section === 'all' || section === 'feedback') {
              parts.push(`## Student Feedback & Doc Issues\n` +
                (snapshot.feedback.filter(f => f.status !== 'fixed').slice(0, 8).map((f, i) => `${i + 1}. [${f.kind}/${f.category}/${f.status}] ${f.doc_title ? `(${f.doc_title}) ` : ''}${String(f.message).slice(0, 140)}`).join('\n') || '- No unresolved feedback items.') +
                `\n- Focus files: \`src/sheets/report.ts\`, \`data/pyq_overrides.json\``);
            }
            if (section === 'all' || section === 'monetization') {
              parts.push(`## Support & Partner Conversion\n- Support Sessions: ${ov.support_impressions} impressions, ${ov.support_unique_intents} intents (INR ${ov.support_gross_intent_inr})\n- Partner Leads: ${snapshot.partner_inquiries.length}\n- Focus files: \`src/sheets/support.ts\`, \`src/sheets/partner.ts\``);
            }
            parts.push(`\n## Engineering Directive\n> Analyze the telemetry above for SGOU Scholar, identify the highest-leverage root causes across the listed source files, propose concrete code patches without breaking offline PWA functionality, and list verification commands (\`npm run build\`, \`npm test\`, \`npm run test:e2e\`).`);

            return new Response(parts.join('\n\n'), {
              status: 200,
              headers: {
                ...corsHeaders,
                'Content-Type': 'text/markdown; charset=utf-8',
                'Content-Disposition': `attachment; filename="sgou_prompt_${section}_${tf}_${Date.now()}.md"`
              }
            });
          }

          return new Response(JSON.stringify({ error: 'Unsupported format' }), { status: 400, headers: corsHeaders });
        }

        if (action === 'recent_events') {
          const tf = urlObj.searchParams.get('timeframe') || urlObj.searchParams.get('period') || 'all';
          const evtCond = getTimeFilter(tf, 'created_at');
          const { results } = await env.DB.prepare(`
            SELECT id, user_id, session_id, event_type, page_url, selector, text_snippet, details_json,
                   COALESCE(strftime('%Y-%m-%dT%H:%M:%SZ', created_at), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')) AS created_at
            FROM telemetry_events
            WHERE ${evtCond}
            ORDER BY id DESC
            LIMIT 100
          `).all();
          return new Response(JSON.stringify({ recent_events: results }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
        }

        if (action === 'programme_leaderboard') {
          const tf = (urlObj.searchParams.get('timeframe') || urlObj.searchParams.get('period') || 'all').toLowerCase();
          if (tf === 'all') {
            const { results } = await env.DB.prepare(`
              SELECT programme, level_tier, session_count, download_count, read_count, search_count,
                     ROUND(total_dwell_sec / 3600.0, 2) as total_read_hours,
                     CASE WHEN read_count > 0 THEN ROUND(total_dwell_sec / read_count, 1) ELSE 0 END as avg_dwell_sec
              FROM programme_ledger
              ORDER BY session_count DESC
              LIMIT 15
            `).all();
            if (results && results.length) {
              return jsonCachedResponse({ leaderboard: results });
            }
          }
          const evtCond = getTimeFilter(tf, 'created_at');
          const { results } = await env.DB.prepare(`
            SELECT 
              COALESCE(NULLIF(json_extract(details_json, '$.prog'), ''), NULLIF(json_extract(details_json, '$.code'), ''), 'General Academic') as programme,
              MAX(NULLIF(json_extract(details_json, '$.lv'), '')) as level_tier,
              COUNT(DISTINCT session_id) as session_count,
              COUNT(CASE WHEN event_type IN ('document_download', 'reader_download') THEN 1 END) as download_count,
              COUNT(CASE WHEN event_type IN ('reader_open', 'reader_load') THEN 1 END) as read_count,
              COUNT(CASE WHEN event_type IN ('search', 'search_focused') THEN 1 END) as search_count,
              ROUND(COALESCE(SUM(CASE WHEN event_type = 'reader_page_dwell' THEN cast(COALESCE(json_extract(details_json, '$.dwell_seconds'), json_extract(details_json, '$.dwell_sec')) as real) END), 0) / 3600.0, 2) as total_read_hours,
              ROUND(AVG(CASE WHEN event_type = 'reader_page_dwell' THEN cast(COALESCE(json_extract(details_json, '$.dwell_seconds'), json_extract(details_json, '$.dwell_sec')) as real) END), 1) as avg_dwell_sec
            FROM telemetry_events
            WHERE event_type IN ('programme_open', 'subject_open', 'reader_open', 'reader_load', 'document_download', 'reader_download', 'reader_page_dwell', 'search')
              AND ${evtCond}
            GROUP BY programme
            HAVING programme != 'General Academic'
            ORDER BY session_count DESC
            LIMIT 15
          `).all();

          return jsonCachedResponse({ leaderboard: results || [] });
        }

        if (action === 'regional_valuation') {
          const { results } = await env.DB.prepare(`
            SELECT 
              COALESCE(region, 'Kerala') as district,
              COALESCE(city, 'Statewide') as primary_hub,
              COUNT(DISTINCT session_id) as student_reach,
              ROUND(COUNT(DISTINCT session_id) * 15.0 + 1500, 0) as suggested_sponsorship_fee_inr
            FROM telemetry_sessions
            WHERE region IS NOT NULL AND region != ''
            GROUP BY district
            ORDER BY student_reach DESC
            LIMIT 14
          `).all();

          return new Response(JSON.stringify({ regional_valuation: results || [] }), {
            status: 200,
            headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60' }
          });
        }

        if (action === 'partner_inquiries') {
          const { results } = await env.DB.prepare(`
            SELECT 
              COALESCE(json_extract(details_json, '$.org'), json_extract(details_json, '$.brand_name')) as brand_name,
              COALESCE(json_extract(details_json, '$.tier'), json_extract(details_json, '$.category')) as category,
              json_extract(details_json, '$.district') as district,
              COALESCE(json_extract(details_json, '$.channel'), json_extract(details_json, '$.contact')) as contact,
              json_extract(details_json, '$.notes') as notes,
              COALESCE(strftime('%Y-%m-%dT%H:%M:%SZ', created_at), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')) AS created_at
            FROM telemetry_events
            WHERE event_type = 'partner_inquiry'
            ORDER BY id DESC
            LIMIT 25
          `).all();

          return new Response(JSON.stringify({ inquiries: results || [] }), {
            status: 200,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
          });
        }

        if (action === 'monetization') {
          const { results: modalEvents } = await env.DB.prepare(`
            SELECT session_id, event_type, details_json, created_at
            FROM telemetry_events
            WHERE event_type LIKE 'support_%'
            ORDER BY id DESC
            LIMIT 1000
          `).all();

          let impressions = 0;
          const modalSessions = new Set();
          const sessionIntentAmt = new Map();
          const contextCounts = { download: 0, reader: 0, home: 0, manual: 0 };
          const chipCounts = { '15': 0, '25': 0, '50': 0, '100': 0, 'custom': 0 };
          const channelCounts = { upi_tap: 0, qr_download: 0, vpa_copy: 0, qr_view: 0 };
          const dismissalCounts = { close_btn: 0, done_btn: 0, backdrop: 0, escape_key: 0 };
          const dwellBeforePay = [];
          const dwellBounced = [];

          (modalEvents || []).forEach(evt => {
            let d = {};
            try { d = JSON.parse(evt.details_json || '{}'); } catch (_) {}
            const t = evt.event_type;
            const sidKey = evt.session_id || `row_${evt.created_at}`;

            if (t === 'support_modal_open') {
              impressions++;
              modalSessions.add(sidKey);
              const ctx = d.context || 'home';
              contextCounts[ctx] = (contextCounts[ctx] || 0) + 1;
            } else if (t === 'support_amount_select') {
              const amtStr = String(d.amount || '25');
              chipCounts[amtStr] = (chipCounts[amtStr] || 0) + 1;
            } else if (t === 'support_upi_click' || t === 'support_qr_download' || t === 'support_copy_upi') {
              if (t === 'support_upi_click') channelCounts.upi_tap++;
              else if (t === 'support_qr_download') channelCounts.qr_download++;
              else channelCounts.vpa_copy++;
              const amt = Number(d.amount) || 25;
              sessionIntentAmt.set(sidKey, Math.max(sessionIntentAmt.get(sidKey) || 0, amt));
              if (t === 'support_upi_click' && d.dwell_ms) dwellBeforePay.push(d.dwell_ms / 1000);
            } else if (t === 'support_qr_toggle') {
              if (d.is_shown || d.visible) channelCounts.qr_view++;
            } else if (t === 'support_modal_dismiss') {
              const reason = d.reason || 'close_btn';
              dismissalCounts[reason] = (dismissalCounts[reason] || 0) + 1;
              if (!d.has_engaged_payment && d.dwell_ms) {
                dwellBounced.push(d.dwell_ms / 1000);
              }
            }
          });

          const rawActionCount = channelCounts.upi_tap + channelCounts.qr_download + channelCounts.vpa_copy;
          const uniqueIntents = sessionIntentAmt.size;
          let grossIntentInr = 0;
          for (const v of sessionIntentAmt.values()) grossIntentInr += v;
          const denom = modalSessions.size > 0 ? modalSessions.size : impressions;
          const conversionRate = denom > 0 ? Math.min(100, Math.round((uniqueIntents / denom) * 1000) / 10) : 0;
          const avgDwellPay = dwellBeforePay.length > 0 ? Math.round(dwellBeforePay.reduce((a, b) => a + b, 0) / dwellBeforePay.length) : 0;
          const avgDwellBounce = dwellBounced.length > 0 ? Math.round(dwellBounced.reduce((a, b) => a + b, 0) / dwellBounced.length) : 0;

          return new Response(JSON.stringify({
            monetization: {
              impressions,
              unique_sessions: modalSessions.size,
              total_intents: uniqueIntents,
              raw_action_count: rawActionCount,
              conversion_rate: conversionRate,
              gross_intent_inr: grossIntentInr,
              avg_dwell_pay_seconds: avgDwellPay,
              avg_dwell_bounce_seconds: avgDwellBounce,
              context_breakdown: contextCounts,
              chip_breakdown: chipCounts,
              channel_breakdown: channelCounts,
              dismissal_breakdown: dismissalCounts
            }
          }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
        }

        if (action === 'ui_attention') {
          const [attRes, deadRes, zeroRes] = await Promise.all([
            env.DB.prepare(`
              SELECT selector, zone, text_sample as text, click_count as clicks,
                     CASE WHEN samples > 0 THEN ROUND(CAST(x_sum AS REAL) / samples) ELSE 50 END as avg_x_pct,
                     CASE WHEN samples > 0 THEN ROUND(CAST(y_sum AS REAL) / samples) ELSE 50 END as avg_y_pct
              FROM ui_attention_ledger
              ORDER BY click_count DESC
              LIMIT 20
            `).all(),
            env.DB.prepare(`
              SELECT selector, text_snippet, details_json
              FROM telemetry_events
              WHERE event_type = 'dead_click'
              ORDER BY id DESC
              LIMIT 12
            `).all(),
            env.DB.prepare(`
              SELECT query, category, hit_count, last_searched
              FROM zero_search_ledger
              ORDER BY hit_count DESC
              LIMIT 10
            `).all()
          ]);

          const zoneMap = {
            header: 0, nav: 0, home_hero: 0, search: 0, browse: 0,
            subject: 0, library: 0, reader_toolbar: 0, reader_canvas: 0,
            reader_selpill: 0, support_modal: 0, feedback_modal: 0, sheet: 0, content: 0
          };
          const attRows = attRes.results || [];
          attRows.forEach(el => {
            const z = el.zone || 'content';
            zoneMap[z] = (zoneMap[z] || 0) + (Number(el.clicks) || 0);
          });

          const deadClicks = (deadRes.results || []).map(evt => {
            let d = {};
            try { d = JSON.parse(evt.details_json || '{}'); } catch (_) {}
            return {
              element: d.tag || evt.selector || 'unknown',
              text: d.text || evt.text_snippet || '',
              zone: d.zone || 'content',
              x_pct: d.x_pct || 50,
              y_pct: d.y_pct || 50
            };
          });

          const lowElements = attRows
            .filter(el => (Number(el.clicks) || 0) <= 2)
            .slice(-6)
            .map(el => ({
              element: el.selector,
              label: el.text || el.selector,
              reason: `Low engagement (${el.clicks} clicks in window)`,
              recommendation: `Inspect placement inside ${el.zone}`
            }));

          return jsonCachedResponse({
            ui_attention: {
              top_clicked_elements: attRows.slice(0, 12),
              zone_distribution: zoneMap,
              dead_clicks: deadClicks,
              ignored_elements: lowElements,
              unmet_demand_gaps: zeroRes.results || []
            }
          });
        }

        if (action === 'feedback') {
          const kind = urlObj.searchParams.get('kind') || 'all';
          const cond = kind === 'all' ? '1=1' : 'kind = ?';
          const stmt = env.DB.prepare(`
            SELECT id, kind, category, sentiment, message, doc_spec, doc_title, contact, diagnostics_json, status, created_at
            FROM feedback_ledger
            WHERE ${cond}
            ORDER BY id DESC
            LIMIT 100
          `);
          const items = (kind === 'all' ? (await stmt.all()) : (await stmt.bind(kind).all())).results || [];
          const summary = await env.DB.prepare(`
            SELECT
              COUNT(*) as total,
              SUM(CASE WHEN status = 'new' THEN 1 ELSE 0 END) as unread_count,
              SUM(CASE WHEN kind = 'feedback' THEN 1 ELSE 0 END) as app_feedback,
              SUM(CASE WHEN kind = 'doc_issue' THEN 1 ELSE 0 END) as doc_issues
            FROM feedback_ledger
          `).first();
          return new Response(JSON.stringify({ feedback: { summary, items } }), {
            status: 200,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
          });
        }

        if (action === 'feedback_status' && request.method === 'POST') {
          const body = await request.json();
          const fbId = Number(body.id);
          const nextStatus = ['new', 'reviewed', 'fixed'].includes(body.status) ? body.status : 'reviewed';
          if (!Number.isFinite(fbId) || fbId <= 0) {
            return new Response(JSON.stringify({ error: 'Invalid feedback id' }), { status: 400, headers: corsHeaders });
          }
          await env.DB.prepare('UPDATE feedback_ledger SET status = ? WHERE id = ?').bind(nextStatus, fbId).run();
          return new Response(JSON.stringify({ ok: true, id: fbId, status: nextStatus }), {
            status: 200,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
          });
        }

        if (action === 'reader_perf') {
          const [loadRes, errRes, vitalRes, countsAgg] = await Promise.all([
            env.DB.prepare(`SELECT details_json, created_at FROM telemetry_events WHERE event_type = 'reader_load' ORDER BY id DESC LIMIT 200`).all(),
            env.DB.prepare(`SELECT id, user_id, session_id, event_type, page_url, details_json, created_at FROM telemetry_events WHERE event_type IN ('reader_error', 'js_error', 'promise_rejection', 'asset_error', 'api_error', 'pdf_slow_load', 'ui_lag') ORDER BY id DESC LIMIT 60`).all(),
            env.DB.prepare(`SELECT details_json FROM telemetry_events WHERE event_type = 'web_vital' ORDER BY id DESC LIMIT 200`).all(),
            env.DB.prepare(`SELECT SUM(CASE WHEN event_type = 'reader_zoom' THEN 1 ELSE 0 END) as zooms, SUM(CASE WHEN event_type = 'reader_pdf_search' THEN 1 ELSE 0 END) as pdf_searches, SUM(CASE WHEN event_type IN ('ui_lag', 'pdf_slow_load') THEN 1 ELSE 0 END) as lags FROM telemetry_events WHERE event_type IN ('reader_zoom', 'reader_pdf_search', 'ui_lag', 'pdf_slow_load')`).first()
          ]);
          const loadEvts = loadRes.results || [];
          const errEvts = errRes.results || [];
          const vitalEvts = vitalRes.results || [];

          const latencies = [];
          const sources = { offline: 0, proxy: 0, direct: 0 };
          loadEvts.forEach(r => {
            try {
              const d = JSON.parse(r.details_json || '{}');
              if (typeof d.first_page_ms === 'number' && d.first_page_ms > 0) latencies.push(d.first_page_ms);
              if (d.source && sources[d.source] !== undefined) sources[d.source]++;
            } catch (_) {}
          });
          latencies.sort((a, b) => a - b);
          const p50 = Math.round(calcPercentile(latencies, 0.5));
          const p95 = Math.round(calcPercentile(latencies, 0.95));

          const zoomCount = Number(countsAgg?.zooms) || 0;
          const pdfSearchCount = Number(countsAgg?.pdf_searches) || 0;
          const lagCount = Number(countsAgg?.lags) || 0;

          const vitals = { LCP: [], FCP: [], CLS: [] };
          vitalEvts.forEach(v => {
            try {
              const d = JSON.parse(v.details_json || '{}');
              if (d.metric && Array.isArray(vitals[d.metric]) && typeof d.value === 'number') {
                vitals[d.metric].push(d.value);
              } else {
                if (typeof d.lcp_ms === 'number' && d.lcp_ms > 0) vitals.LCP.push(d.lcp_ms);
                if (typeof d.fcp_ms === 'number' && d.fcp_ms > 0) vitals.FCP.push(d.fcp_ms);
                if (typeof d.cls === 'number') vitals.CLS.push(d.cls);
              }
            } catch (_) {}
          });
          vitals.LCP.sort((a, b) => a - b);
          vitals.FCP.sort((a, b) => a - b);
          vitals.CLS.sort((a, b) => a - b);

          return jsonCachedResponse({
            reader_perf: {
              loads: loadEvts.length,
              first_page_p50_ms: p50,
              first_page_p95_ms: p95,
              sources,
              zoom_events: zoomCount,
              pdf_searches: pdfSearchCount,
              lag_events: lagCount,
              vitals: {
                method: 'p75',
                lcp_ms: Math.round(calcPercentile(vitals.LCP, 0.75)),
                fcp_ms: Math.round(calcPercentile(vitals.FCP, 0.75)),
                cls: Math.round(calcPercentile(vitals.CLS, 0.75) * 1000) / 1000
              },
              errors: errEvts.map(e => ({ ...e, details: (() => { try { return JSON.parse(e.details_json || '{}'); } catch (_) { return {}; } })() }))
            }
          });
        }

        if (action === 'ui_heuristics') {
          const ovCounts = await env.DB.prepare(`
            SELECT
              (SELECT COUNT(*) FROM telemetry_events WHERE event_type = 'feedback_submit') as fb_count,
              (SELECT COUNT(*) FROM telemetry_events WHERE event_type = 'reader_pdf_search') as search_in_pdf,
              (SELECT COUNT(*) FROM telemetry_events WHERE event_type = 'document_download') as dl_count,
              (SELECT COUNT(*) FROM telemetry_events WHERE event_type IN ('reader_error', 'js_error', 'promise_rejection')) as err_count
          `).first() || {};
          const diagnostics = [
            {
              target: 'PDF Reader Telemetry',
              headline: `${ovCounts.search_in_pdf || 0} in-PDF word searches & ${ovCounts.dl_count || 0} offline saves recorded`,
              evidence: 'Measured directly from v2.0.1 focused PDF engine & Downloads ledger.',
              recommendation: 'Monitor first-page render latency in the Reader Perf & Errors tab.',
              impact: 'READER PERFORMANCE'
            },
            {
              target: 'Student Feedback & Stability',
              headline: `${ovCounts.fb_count || 0} feedback submissions and ${ovCounts.err_count || 0} captured errors`,
              evidence: 'Every Feedback submission includes device diagnostics & error history.',
              recommendation: 'Review new feedback rows regularly inside the Feedback Inbox tab.',
              impact: 'PRODUCT QUALITY'
            }
          ];

          return new Response(JSON.stringify({ ui_heuristics: diagnostics }), {
            status: 200,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
          });
        }

        if (action === 'storage_stats') {
          const stats = await env.DB.prepare(`
            SELECT
              (SELECT COUNT(*) FROM telemetry_events) as telemetry_events,
              (SELECT COUNT(*) FROM telemetry_sessions) as telemetry_sessions,
              (SELECT COUNT(*) FROM telemetry_users) as telemetry_users,
              (SELECT COUNT(*) FROM reading_dwell_ledger) as reading_dwell_ledger,
              (SELECT COUNT(*) FROM programme_ledger) as programme_ledger,
              (SELECT COUNT(*) FROM daily_stats_ledger) as daily_stats_ledger,
              (SELECT COUNT(*) FROM ui_attention_ledger) as ui_attention_ledger,
              (SELECT COUNT(*) FROM zero_search_ledger) as zero_search_ledger,
              (SELECT COUNT(*) FROM rage_click_ledger) as rage_click_ledger,
              (SELECT COUNT(*) FROM feedback_ledger) as feedback_ledger,
              (SELECT COUNT(*) FROM telemetry_events WHERE created_at < datetime('now', '-14 days')) as expired_14d_events,
              (SELECT COUNT(*) FROM telemetry_events WHERE event_type IN ('ui_click', 'route_view', 'web_vital', 'reader_zoom', 'reader_comfort_change', 'reader_doc_switch', 'reader_selection_action') AND created_at < datetime('now', '-7 days')) as expired_7d_passive
          `).first() || {};
          return new Response(JSON.stringify({ ok: true, retention: '7d_passive / 14d_raw', tables: stats }), {
            status: 200,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
          });
        }

        if (action === 'prune_telemetry' && request.method === 'POST') {
          const res = await env.DB.batch([
            env.DB.prepare("DELETE FROM telemetry_events WHERE event_type IN ('ui_click', 'route_view', 'web_vital', 'reader_zoom', 'reader_comfort_change', 'reader_doc_switch', 'reader_selection_action') AND created_at < datetime('now', '-7 days')"),
            env.DB.prepare("DELETE FROM telemetry_events WHERE created_at < datetime('now', '-14 days')"),
            env.DB.prepare("DELETE FROM reading_dwell_ledger WHERE created_at < datetime('now', '-14 days')"),
            env.DB.prepare("DELETE FROM telemetry_sessions WHERE last_active < datetime('now', '-14 days')"),
            env.DB.prepare("DELETE FROM telemetry_users WHERE last_seen < datetime('now', '-14 days')"),
            env.DB.prepare("DELETE FROM zero_search_ledger WHERE last_searched < datetime('now', '-14 days')"),
            env.DB.prepare("DELETE FROM telemetry_aggregate_ledger WHERE day_ist < date('now', '+330 minutes', '-13 months')"),
            env.DB.prepare("DELETE FROM daily_stats_ledger WHERE day_ist < date('now', '+330 minutes', '-13 months')"),
            env.DB.prepare("DELETE FROM programme_ledger WHERE last_active < datetime('now', '-13 months')")
          ]);
          const deletedRows = res.reduce((sum, r) => sum + (Number(r?.meta?.changes) || 0), 0);
          return new Response(JSON.stringify({ ok: true, retention: '7d_passive / 14d_raw / 13mo_aggregate', deleted_rows: deletedRows, pruned_at: new Date().toISOString() }), {
            status: 200,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
          });
        }

        if (action === 'reset_telemetry' && request.method === 'POST') {
          if (isClientRateLimited(adminResetRateLimitMap, clientIp, 5)) {
            return new Response(JSON.stringify({ error: 'Rate limit exceeded for destructive reset action.' }), {
              status: 429,
              headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Retry-After': '60' }
            });
          }
          const body = await request.json().catch(() => ({}));
          if (body.confirm !== 'RESET_ALL_TELEMETRY') {
            return new Response(JSON.stringify({ error: 'Confirmation required: send { "confirm": "RESET_ALL_TELEMETRY" }' }), {
              status: 400,
              headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            });
          }
          const cleared = [
            'telemetry_events',
            'telemetry_sessions',
            'telemetry_users',
            'zero_search_ledger',
            'rage_click_ledger',
            'reading_dwell_ledger',
            'programme_ledger',
            'daily_stats_ledger',
            'ui_attention_ledger',
            'telemetry_aggregate_ledger',
            'feedback_ledger',
            'support_claims',
            'ai_cache'
          ];
          await env.DB.batch(cleared.map(t => env.DB.prepare(`DELETE FROM ${t}`)));
          return new Response(JSON.stringify({ ok: true, cleared, reset_at: new Date().toISOString() }), {
            status: 200,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
          });
        }

        return new Response(JSON.stringify({ error: 'Unknown action' }), { status: 400, headers: corsHeaders });
      } catch (err) {
        return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
      }
    }

    // ========================================================================
    // 3b. AI STUDY COMPANION & SCREENSHOT VERIFICATION ROUTES
    // ========================================================================

    // Route: Verify UPI Payment Screenshot (Instant Vision AI Verification)
    if (pathname === '/api/support/verify-screenshot' && request.method === 'POST') {
      try {
        const body = await request.json();
        const base64Image = body.screenshot_base64 || '';
        const userId = (body.user_id || 'anonymous').trim();
        const deviceFingerprint = (body.device_fingerprint || '').trim();

        if (!base64Image) {
          return new Response(JSON.stringify({ success: false, error: 'No screenshot image provided' }), {
            status: 400,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
          });
        }

        const apiKey = env.GEMINI_API_KEY || (typeof process !== 'undefined' && process.env ? process.env.GEMINI_API_KEY : '');
        if (!apiKey) {
          return new Response(JSON.stringify({ success: false, error: 'AI Verification engine unconfigured (Missing GEMINI_API_KEY)' }), {
            status: 503,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
          });
        }

        // 1. Analyze receipt via Gemini 2.5 Flash Vision
        const receipt = await callGeminiVisionReceipt(apiKey, base64Image);
        const recipient = (receipt.recipient_vpa || '').toLowerCase();
        const status = (receipt.status || '').toUpperCase();
        const utr = (receipt.utr_number || '').replace(/\D/g, '');
        const amount = Number(receipt.amount_inr) || 0;

        // 2. Strict Fraud Validations
        if (status !== 'SUCCESS') {
          return new Response(JSON.stringify({ 
            success: false, 
            error: 'Payment receipt does not indicate a successful transaction.' 
          }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
        }

        if (!recipient.includes('ahayas') && !recipient.includes('oksbi') && !recipient.includes('sbi')) {
          return new Response(JSON.stringify({ 
            success: false, 
            error: 'Receipt payee does not match SGOU Library (ahayas.info@oksbi).' 
          }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
        }

        const plan = deriveStudyPassPlan(amount);
        if (!plan) {
          return new Response(JSON.stringify({ 
            success: false, 
            error: `Minimum contribution for Study Pass is ₹15 (Detected ₹${amount}).` 
          }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
        }

        // 3. Prevent duplicate UTR reuse
        if (utr && utr.length >= 8 && env.DB) {
          const existing = await env.DB.prepare('SELECT utr_number, user_id FROM support_claims WHERE utr_number = ?').bind(utr).first();
          if (existing) {
            return new Response(JSON.stringify({ 
              success: false, 
              error: 'This UPI transaction reference has already been claimed.' 
            }), { status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
          }
        }

        const passkey = generatePasskey();
        const expiresAt = new Date(Date.now() + (plan.days * 86400000)).toISOString();
        const safeUtr = utr || ('UTR' + Date.now());

        if (env.DB) {
          await env.DB.prepare(`
            INSERT INTO support_claims (
              utr_number, user_id, amount, plan_type, passkey,
              queries_allowed, status, verification_source, device_fingerprint,
              client_ip, expires_at
            ) VALUES (?, ?, ?, ?, ?, ?, 'verified', 'screenshot_vision', ?, ?, ?)
          `).bind(safeUtr, userId, amount, plan.plan, passkey, plan.queries, deviceFingerprint, clientIp, expiresAt).run();
        }

        return new Response(JSON.stringify({
          success: true,
          plan: plan.label,
          plan_type: plan.plan,
          expires_at: expiresAt,
          passkey: passkey,
          amount_verified: amount,
          utr_number: safeUtr
        }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

      } catch (err) {
        return new Response(JSON.stringify({ success: false, error: err.message || 'Verification failed' }), {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      }
    }

    // Route: Restore Study Pass via Passkey
    if (pathname === '/api/support/restore-passkey' && request.method === 'POST') {
      try {
        const body = await request.json();
        const passkey = (body.passkey || '').trim().toUpperCase();

        if (!passkey || !env.DB) {
          return new Response(JSON.stringify({ success: false, error: 'Invalid or missing passkey' }), {
            status: 400,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
          });
        }

        const claim = await env.DB.prepare(`
          SELECT plan_type, expires_at, status, queries_allowed, queries_used
          FROM support_claims
          WHERE passkey = ? AND expires_at > CURRENT_TIMESTAMP AND status = 'verified'
        `).bind(passkey).first();

        if (!claim) {
          return new Response(JSON.stringify({ success: false, error: 'Passkey not found or expired' }), {
            status: 404,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
          });
        }

        return new Response(JSON.stringify({
          success: true,
          plan_type: claim.plan_type,
          expires_at: claim.expires_at,
          queries_allowed: claim.queries_allowed
        }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

      } catch (err) {
        return new Response(JSON.stringify({ success: false, error: err.message }), {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      }
    }

    if (pathname === '/api/test-gemini' && request.method === 'GET') {
      const configuredSecret = (env && (env.ADMIN_SECRET || env.ADMIN_SECRET_TOKEN || '')).trim();
      const authHeader = request.headers.get('Authorization') || '';
      const token = authHeader.replace(/^Bearer\s+/i, '').trim();
      if (!configuredSecret || !token || !timingSafeEqual(token, configuredSecret)) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      }
      if (String(env?.AI_ENABLED || '').toLowerCase() !== 'true') {
        return new Response(JSON.stringify({ error: 'AI feature is paused' }), {
          status: 503,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      }
      const apiKey = env.GEMINI_API_KEY || '';
      const testModel = urlObj.searchParams.get('model') || 'gemini-3.8-flash';
      const prompt = urlObj.searchParams.get('prompt') || 'Say hello in 3 words';
      try {
        const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${testModel}:generateContent?key=${apiKey}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }]
          })
        });
        const status = resp.status;
        const text = await resp.text();
        return new Response(JSON.stringify({ status, response: text }), {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      } catch (err) {
        return new Response(JSON.stringify({ error: err.message }), {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      }
    }

    // Route: Passive Zero-Compute AI Tutor Cache Lookup (GET)
    if (pathname === '/api/ai-tutor' && request.method === 'GET') {
      const cacheKey = urlObj.searchParams.get('key');
      if (!cacheKey) {
        return new Response(JSON.stringify({ error: 'Missing cache key' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      }

      if (env.DB) {
        const cached = await env.DB.prepare(`
          SELECT content_markdown, cached_at 
          FROM ai_cache 
          WHERE cache_key = ?
        `).bind(cacheKey).first();

        if (cached) {
          // Asynchronously record hit
          env.DB.prepare('UPDATE ai_cache SET hit_count = hit_count + 1 WHERE cache_key = ?').bind(cacheKey).run().catch(() => {});
          return new Response(JSON.stringify({
            hit: true,
            content_markdown: cached.content_markdown,
            cached_at: cached.cached_at
          }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
        }
      }

      return new Response(JSON.stringify({ hit: false }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    // Route: AI Study Tutor Generation (POST)
    if (pathname === '/api/ai-tutor/generate' && request.method === 'POST') {
      if (String(env?.AI_ENABLED || '').toLowerCase() !== 'true') {
        return new Response(JSON.stringify({ error: 'AI Study Companion is currently paused.' }), {
          status: 503,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      }
      try {
        const body = await request.json();
        const {
          course_code = 'SGOU',
          course_title = '',
          unit_number = 1,
          page_number = 1,
          prompt_type = 'malayalam',
          unit_text = '',
          user_id = 'anon',
          passkey = '',
          cache_key = ''
        } = body;

        // Check if user has active pass
        let isPassActive = false;
        if (passkey && env.DB) {
          const pass = await env.DB.prepare(`
            SELECT id FROM support_claims 
            WHERE passkey = ? AND expires_at > CURRENT_TIMESTAMP AND status = 'verified'
          `).bind(passkey).first();
          if (pass) isPassActive = true;
        }

        // If no active verified Study Pass, enforce IP burst limit + server-side daily D1 quota (5/day per device/IP)
        if (!isPassActive) {
          if (isClientRateLimited(aiTutorRateLimitMap, clientIp, 10)) {
            return new Response(JSON.stringify({ error: 'Rate limit exceeded: Please wait a moment.' }), {
              status: 429,
              headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Retry-After': '60' }
            });
          }
          if (env.DB) {
            const quotaKey = `dev:${String(user_id || 'anon').slice(0, 48)}:${clientIp || 'unknown'}`;
            const dayIst = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
            const row = await env.DB.prepare('SELECT used_count FROM ai_quota_usage WHERE quota_key = ? AND day_ist = ?').bind(quotaKey, dayIst).first();
            if ((Number(row?.used_count) || 0) >= 5) {
              return new Response(JSON.stringify({ error: 'Daily AI generation quota reached. Please upgrade to a Study Pass or try again tomorrow.', code: 'QUOTA_EXCEEDED' }), {
                status: 429,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
              });
            }
            await env.DB.prepare(`
              INSERT INTO ai_quota_usage (quota_key, day_ist, used_count, updated_at)
              VALUES (?, ?, 1, CURRENT_TIMESTAMP)
              ON CONFLICT(quota_key, day_ist) DO UPDATE SET used_count = ai_quota_usage.used_count + 1, updated_at = CURRENT_TIMESTAMP
            `).bind(quotaKey, dayIst).run();
          }
        }

        const apiKey = env.GEMINI_API_KEY || (typeof process !== 'undefined' && process.env ? process.env.GEMINI_API_KEY : '');
        if (!apiKey) {
          return new Response(JSON.stringify({ error: 'AI Tutor service unconfigured (Missing GEMINI_API_KEY)' }), {
            status: 503,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
          });
        }

        const activeCacheKey = cache_key || await sha256Hex(`${course_code}:p${page_number || unit_number}:${prompt_type}`);
        const markdown = await callGeminiStudyTutor(apiKey, course_code, course_title, unit_number, prompt_type, unit_text);
        const now = Date.now();

        if (env.DB) {
          await env.DB.prepare(`
            INSERT INTO ai_cache (
              cache_key, course_code, unit_number, page_number, prompt_type,
              content_markdown, cached_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(cache_key) DO UPDATE SET
              content_markdown = excluded.content_markdown,
              cached_at = excluded.cached_at,
              updated_at = CURRENT_TIMESTAMP,
              hit_count = hit_count + 1
          `).bind(activeCacheKey, course_code, unit_number, page_number || 1, prompt_type, markdown, now).run();
        }

        return new Response(JSON.stringify({
          success: true,
          content_markdown: markdown,
          cached_at: now
        }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

      } catch (err) {
        const statusCode = err.status || 500;
        return new Response(JSON.stringify({
          error: err.message || 'Generation failed',
          code: err.code || 'UNKNOWN'
        }), {
          status: statusCode,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      }
    }

    // ========================================================================
    // 4. PDF STREAMING & DOWNLOAD PROXY ROUTE
    // ========================================================================
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': corsOrigin, 'Vary': 'Origin' }
      });
    }

    const raw = urlObj.searchParams.get('url');
    const customFilename = urlObj.searchParams.get('filename');

    if (!raw || typeof raw !== 'string') {
      return new Response(JSON.stringify({ error: 'Missing url parameter' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': corsOrigin, 'Vary': 'Origin' }
      });
    }

    let parsed;
    try {
      parsed = new URL(raw);
    } catch {
      return new Response(JSON.stringify({ error: 'Invalid URL' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
      });
    }

    if (parsed.protocol !== 'https:') {
      return new Response(JSON.stringify({ error: 'HTTPS protocol required' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
      });
    }

    if (!ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) {
      return new Response(JSON.stringify({ error: 'Host not allowed' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
      });
    }

    let filename = (customFilename || '')
      .replace(/[\r\n\x00-\x1f\x7f/\\]/g, '')
      .replace(/\.\.+/g, '')
      .trim();

    if (!filename) {
      const segs = parsed.pathname.split('/').filter(Boolean);
      filename = (segs[segs.length - 1] || 'document.pdf')
        .replace(/[\r\n\x00-\x1f\x7f/\\]/g, '')
        .trim();
    }
    if (!filename.toLowerCase().endsWith('.pdf')) filename += '.pdf';

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);

      const fetchHeaders = { 'User-Agent': 'SGOU-Cloudflare-Proxy/1.0' };
      const clientRange = request.headers.get('range');
      if (clientRange) {
        fetchHeaders['Range'] = clientRange;
      }

      // Bypass Cloudflare's full-body cacheEverything buffering for Range & HEAD requests so byte-range PDF streaming stays instant
      const bypassFullCache = Boolean(clientRange) || request.method === 'HEAD';
      const fetchOpts = {
        method: request.method === 'HEAD' ? 'HEAD' : 'GET',
        signal: controller.signal,
        headers: fetchHeaders
      };
      if (!bypassFullCache) {
        fetchOpts.cf = { cacheTtl: 604800, cacheEverything: true };
      }

      const upstream = await fetch(raw, fetchOpts);
      clearTimeout(timer);

      if (!upstream.ok && upstream.status !== 206) {
        return Response.redirect(parsed.href, 302);
      }

      const userAgent = request.headers.get('user-agent') || '';
      const isIOS = /iPhone|iPad|iPod/i.test(userAgent) || urlObj.searchParams.get('inline') === '1';
      const disposition = isIOS ? 'inline' : 'attachment';

      const headers = new Headers();
      headers.set('Content-Type', 'application/pdf');
      headers.set('Content-Disposition', `${disposition}; filename="${encodeURIComponent(filename)}"; filename*=UTF-8''${encodeURIComponent(filename)}`);
      headers.set('Access-Control-Allow-Origin', corsOrigin);
      headers.set('Vary', 'Origin');
      headers.set('Access-Control-Expose-Headers', 'Content-Length, Content-Disposition, Content-Range, Accept-Ranges');
      headers.set('Cache-Control', bypassFullCache ? 'no-transform, public, max-age=3600' : 'public, max-age=86400, s-maxage=604800');
      headers.set('X-Content-Type-Options', 'nosniff');
      headers.set('Content-Security-Policy', "default-src 'none'");

      const cl = upstream.headers.get('content-length');
      if (cl) headers.set('Content-Length', cl);
      const cr = upstream.headers.get('content-range');
      if (cr) headers.set('Content-Range', cr);
      const ar = upstream.headers.get('accept-ranges') || 'bytes';
      headers.set('Accept-Ranges', ar);

      return new Response(request.method === 'HEAD' ? null : upstream.body, {
        status: upstream.status,
        headers
      });

    } catch (err) {
      return Response.redirect(parsed.href, 302);
    }
  },
  async scheduled(controller, env, ctx) {
    if (!env || !env.DB) return;
    ctx.waitUntil((async () => {
      await ensureD1Schema(env.DB);
      await env.DB.batch([
        env.DB.prepare("DELETE FROM telemetry_events WHERE event_type IN ('ui_click', 'route_view', 'web_vital', 'reader_zoom', 'reader_comfort_change', 'reader_doc_switch', 'reader_selection_action') AND created_at < datetime('now', '-7 days')"),
        env.DB.prepare("DELETE FROM telemetry_events WHERE created_at < datetime('now', '-14 days')"),
        env.DB.prepare("DELETE FROM reading_dwell_ledger WHERE created_at < datetime('now', '-14 days')"),
        env.DB.prepare("DELETE FROM telemetry_sessions WHERE last_active < datetime('now', '-14 days')"),
        env.DB.prepare("DELETE FROM telemetry_users WHERE last_seen < datetime('now', '-14 days')"),
        env.DB.prepare("DELETE FROM zero_search_ledger WHERE last_searched < datetime('now', '-14 days')"),
        env.DB.prepare("DELETE FROM telemetry_aggregate_ledger WHERE day_ist < date('now', '+330 minutes', '-13 months')"),
        env.DB.prepare("DELETE FROM daily_stats_ledger WHERE day_ist < date('now', '+330 minutes', '-13 months')"),
        env.DB.prepare("DELETE FROM programme_ledger WHERE last_active < datetime('now', '-13 months')")
      ]);
    })());
  }
};
