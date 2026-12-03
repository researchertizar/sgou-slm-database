// ===============================================
//  SGOU Local Development Server
//  Run: node dev_server.js
//  Provides local static file hosting AND proxies /api/download
// ===============================================

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');

// Load .env configuration for local development environment if present
const envFilePath = path.join(__dirname, '.env');
if (fs.existsSync(envFilePath)) {
  const envContent = fs.readFileSync(envFilePath, 'utf8');
  envContent.split(/\r?\n/).forEach(line => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx !== -1) {
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  });
}

const PORT = process.argv[2] ? parseInt(process.argv[2], 10) : (process.env.PORT ? parseInt(process.env.PORT, 10) : 3030);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.pdf': 'application/pdf'
};

// ============================================================================
// Real Persistent SQLite Telemetry Engine (Zero Dependencies, Node 24 Native)
// ============================================================================
const DB_PATH = process.env.SGOU_TELEMETRY_DB || path.join(__dirname, 'data', 'telemetry.db');
const db = new DatabaseSync(DB_PATH);

// Ensure backward-compatible migrations for existing SQLite telemetry database
try {
  const tableCheck = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='telemetry_sessions'").get();
  if (tableCheck) {
    const tableInfo = db.prepare("PRAGMA table_info(telemetry_sessions)").all();
    const colNames = tableInfo.map(c => c.name);
    if (!colNames.includes('user_id')) db.exec("ALTER TABLE telemetry_sessions ADD COLUMN user_id TEXT");
    if (!colNames.includes('is_returning')) db.exec("ALTER TABLE telemetry_sessions ADD COLUMN is_returning INTEGER DEFAULT 0");
    if (!colNames.includes('visit_count')) db.exec("ALTER TABLE telemetry_sessions ADD COLUMN visit_count INTEGER DEFAULT 1");
    if (!colNames.includes('is_active')) db.exec("ALTER TABLE telemetry_sessions ADD COLUMN is_active INTEGER DEFAULT 0");
  }
  const evtTableCheck = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='telemetry_events'").get();
  if (evtTableCheck) {
    const evtCols = db.prepare("PRAGMA table_info(telemetry_events)").all().map(c => c.name);
    if (!evtCols.includes('user_id')) db.exec("ALTER TABLE telemetry_events ADD COLUMN user_id TEXT");
  }
} catch (e) {
  console.warn('[DB Migration]', e);
}

// Initialize schema from cloudflare-worker/schema.sql
const schemaPath = path.join(__dirname, 'cloudflare-worker', 'schema.sql');
if (fs.existsSync(schemaPath)) {
  db.exec(fs.readFileSync(schemaPath, 'utf8'));
}

// Rate limiting map for authentication (ip -> { attempts, lockedUntil })
const authRateLimits = new Map();

function isRateLimited(ip) {
  // Loopback / localhost exemption so local developer is never locked out on their own machine
  if (ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1' || ip === 'localhost') return false;
  const record = authRateLimits.get(ip);
  if (!record) return false;
  if (record.lockedUntil && Date.now() < record.lockedUntil) return true;
  if (record.lockedUntil && Date.now() >= record.lockedUntil) {
    authRateLimits.delete(ip);
    return false;
  }
  return false;
}

function recordFailedAuth(ip) {
  const record = authRateLimits.get(ip) || { attempts: 0, lockedUntil: 0 };
  record.attempts++;
  if (record.attempts >= 5) {
    record.lockedUntil = Date.now() + 15 * 60 * 1000; // 15 mins
  }
  authRateLimits.set(ip, record);
}

function clearAuthFailures(ip) {
  authRateLimits.delete(ip);
}

// Sliding-window general rate limits (clientIp -> timestamps array)
const telemetryRateLimits = new Map();
const queryRateLimits = new Map();

function isGeneralRateLimited(map, clientIp, maxPerMinute) {
  if (clientIp === '127.0.0.1' || clientIp === '::1' || clientIp === '::ffff:127.0.0.1' || clientIp === 'localhost') return false;
  const now = Date.now();
  const windowStart = now - 60000;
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

function verifyAdminToken(token) {
  const configuredSecret = (process.env.SGOU_ADMIN_SECRET || 'dev_secret_token_change_in_production').trim();
  if (!configuredSecret) {
    return false;
  }
  if (!token) return false;
  const expectedHash = crypto.createHash('sha256').update(configuredSecret).digest();
  const providedHash = crypto.createHash('sha256').update(String(token).trim()).digest();
  return crypto.timingSafeEqual(expectedHash, providedHash);
}

const server = http.createServer((req, res) => {
  const reqUrl = new URL(req.url, `http://${req.headers.host || 'localhost:' + PORT}`);
  const clientIp = req.socket.remoteAddress || '127.0.0.1';

  // 1. Real Ingestion Route: /api/telemetry (POST)
  if (reqUrl.pathname === '/api/telemetry' && req.method === 'POST') {
    // Sliding-window Rate Limiting: Max 60 telemetry requests per minute
    if (isGeneralRateLimited(telemetryRateLimits, clientIp, 60)) {
      res.writeHead(429, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Retry-After': '60' });
      return res.end(JSON.stringify({ error: 'Rate limit exceeded: Max 60 telemetry requests per minute.' }));
    }

    // DoS Protection: max 64KB payload
    const contentLength = parseInt(req.headers['content-length'] || '0', 10);
    if (contentLength > 65536) {
      res.writeHead(413, { 'Content-Type': 'application/json' });
      if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ error: 'Payload too large (max 64KB)' }));
    }

    let body = '';
    let bytesReceived = 0;
    req.on('data', chunk => {
      bytesReceived += chunk.length;
      if (bytesReceived > 65536) {
        res.writeHead(413, { 'Content-Type': 'application/json' });
        req.destroy();
        return;
      }
      body += chunk;
    });

    req.on('end', () => {
      try {
        const payload = JSON.parse(body);
        const { sid, uid = null, is_returning = 0, visit_count = 1, is_active = 0, profile = {}, events = [] } = payload;
        if (!sid) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
          return res.end(JSON.stringify({ error: 'Missing session ID' }));
        }

        // Upsert real session into SQLite
        db.prepare(`
          INSERT INTO telemetry_sessions (
            session_id, user_id, is_returning, visit_count, is_active,
            country, region, city, isp, device_type, screen_res,
            viewport, dpr, ram_gb, cpu_cores, touch, is_pwa, network_type,
            downlink_mbps, rtt_ms, save_data, theme, last_active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
          ON CONFLICT(session_id) DO UPDATE SET
            last_active = CURRENT_TIMESTAMP,
            user_id = COALESCE(excluded.user_id, telemetry_sessions.user_id),
            is_returning = MAX(telemetry_sessions.is_returning, excluded.is_returning),
            visit_count = MAX(telemetry_sessions.visit_count, excluded.visit_count),
            is_active = MAX(telemetry_sessions.is_active, excluded.is_active),
            network_type = excluded.network_type,
            downlink_mbps = excluded.downlink_mbps,
            rtt_ms = excluded.rtt_ms,
            theme = excluded.theme
        `).run(
          sid,
          uid,
          is_returning ? 1 : 0,
          visit_count,
          is_active ? 1 : 0,
          'IN',
          'Kerala',
          'Kollam',
          'Local Development Server',
          profile.touch ? 'mobile' : 'desktop',
          profile.screen || null,
          profile.viewport || null,
          profile.dpr || 1,
          profile.ram_gb || null,
          profile.cores || null,
          profile.touch ? 1 : 0,
          profile.pwa ? 1 : 0,
          profile.net_type || 'unknown',
          profile.downlink || null,
          profile.rtt || null,
          profile.save_data ? 1 : 0,
          profile.theme || 'dark'
        );

        // Upsert user identification record cleanly on boot, milestones, reads, and downloads
        const hasDownloads = events.filter(e => e.t === 'document_download' || e.t === 'reader_download').length;
        const hasReads = events.filter(e => e.t === 'reader_open').length;
        const shouldSyncUser = payload.sync_user === 1 || events.some(e => e.t === 'app_boot' || e.t === 'document_download' || e.t === 'reader_open' || e.t === 'reader_page_dwell');
        if (uid && shouldSyncUser) {
          db.prepare(`
            INSERT INTO telemetry_users (
              user_id, first_seen, last_seen, total_sessions, total_downloads, total_reads, country, region, city, device_type
            ) VALUES (?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(user_id) DO UPDATE SET
              last_seen = CURRENT_TIMESTAMP,
              total_sessions = MAX(telemetry_users.total_sessions, excluded.total_sessions),
              total_downloads = telemetry_users.total_downloads + excluded.total_downloads,
              total_reads = telemetry_users.total_reads + excluded.total_reads,
              country = COALESCE(excluded.country, telemetry_users.country),
              region = COALESCE(excluded.region, telemetry_users.region),
              city = COALESCE(excluded.city, telemetry_users.city),
              device_type = COALESCE(excluded.device_type, telemetry_users.device_type)
          `).run(uid, visit_count, hasDownloads, hasReads, 'IN', 'Kerala', 'Kollam', profile.touch ? 'mobile' : 'desktop');
        }

        // Insert real events into SQLite
        const insertEvt = db.prepare(`
          INSERT INTO telemetry_events (session_id, user_id, event_type, page_url, time_offset_ms, selector, text_snippet, details_json)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `);
        const insertZero = db.prepare(`
          INSERT INTO zero_search_ledger (query, category, hit_count, last_searched)
          VALUES (?, ?, 1, CURRENT_TIMESTAMP)
          ON CONFLICT(query) DO UPDATE SET hit_count = hit_count + 1, last_searched = CURRENT_TIMESTAMP
        `);
        const insertRage = db.prepare(`
          INSERT INTO rage_click_ledger (element_selector, text_sample, rage_count, last_rage)
          VALUES (?, ?, 1, CURRENT_TIMESTAMP)
          ON CONFLICT(element_selector) DO UPDATE SET rage_count = rage_count + 1, last_rage = CURRENT_TIMESTAMP
        `);
        const insertReading = db.prepare(`
          INSERT INTO reading_dwell_ledger (session_id, course_code, page_number, dwell_seconds)
          VALUES (?, ?, ?, ?)
        `);

        for (const evt of events) {
          const d = evt.d || {};
          insertEvt.run(
            sid,
            uid || null,
            evt.t || 'generic',
            evt.url || '/',
            evt.ts || 0,
            d.selector || d.el || d.tag || null,
            d.text || null,
            JSON.stringify(d)
          );

          if (evt.t === 'zero_search' && d.q) {
            insertZero.run(String(d.q).trim().toLowerCase(), d.tab || 'ALL');
          }
          if (evt.t === 'rage_click' && d.selector) {
            insertRage.run(String(d.selector).slice(0, 100), String(d.text || '').slice(0, 50));
          }
          if (evt.t === 'reader_page_dwell' && d.course_code) {
            const dwellSec = Number(d.dwell_seconds ?? d.dwell_sec ?? (d.duration_ms ? d.duration_ms / 1000 : 0)) || 0;
            if (dwellSec >= 1 && dwellSec <= 1800) {
              insertReading.run(sid, d.course_code, d.page || 1, dwellSec);
            }
          }
        }

        // Headers will be set per action
        res.end(JSON.stringify({ ok: true, stored: events.length }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        res.end(JSON.stringify({ error: err.message }));
      }
    });
    return;
  }

  // 1b. Feedback & Document Issue Route: /api/feedback (POST)
  if (reqUrl.pathname === '/api/feedback' && req.method === 'POST') {
    let rawBody = '';
    req.on('data', chunk => {
      rawBody += chunk;
      if (rawBody.length > 32768) req.destroy();
    });
    req.on('end', () => {
      try {
        const b = JSON.parse(rawBody || '{}');
        const kind = b.kind === 'doc_issue' ? 'doc_issue' : 'feedback';
        const category = String(b.category || 'General').slice(0, 80);
        const sentiment = b.sentiment ? String(b.sentiment).slice(0, 32) : null;
        const message = String(b.message || category).slice(0, 2000);
        const docSpec = b.doc_spec ? String(b.doc_spec).slice(0, 120) : null;
        const docTitle = b.doc_title ? String(b.doc_title).slice(0, 160) : null;
        const contact = b.contact ? String(b.contact).slice(0, 120) : null;
        const diagnostics = b.diagnostics ? JSON.stringify(b.diagnostics).slice(0, 4000) : null;
        const info = db.prepare(`
          INSERT INTO feedback_ledger (
            session_id, user_id, kind, category, sentiment, message,
            doc_spec, doc_title, contact, diagnostics_json, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new')
        `).run(b.sid || null, b.uid || null, kind, category, sentiment, message, docSpec, docTitle, contact, diagnostics);
        res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ ok: true, id: info.lastInsertRowid }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ ok: false, error: err.message }));
      }
    });
    return;
  }

  // 2. Real Query Route: /api/analytics/query (GET or POST)
  if (reqUrl.pathname === '/api/analytics/query') {
    // Sliding-window general rate limiting: Max 60 queries per minute
    if (isGeneralRateLimited(queryRateLimits, clientIp, 60)) {
      res.writeHead(429, {
        'Content-Type': 'application/json',
        'Retry-After': '60',
        'Access-Control-Allow-Origin': '*'
      });
      return res.end(JSON.stringify({ error: 'Rate limit exceeded: Max 60 queries per minute.' }));
    }

    // Brute-force rate limiting check
    if (isRateLimited(clientIp)) {
      res.writeHead(429, {
        'Content-Type': 'application/json',
        'Retry-After': '900',
        'Access-Control-Allow-Origin': '*'
      });
      if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ error: 'Too many failed login attempts. Locked out for 15 minutes.' }));
    }

    // Cryptographic timing-safe token verification
    const authHeader = req.headers['authorization'] || '';
    const token = authHeader.replace(/^Bearer\s+/i, '') || reqUrl.searchParams.get('token');

    if (!verifyAdminToken(token)) {
      recordFailedAuth(clientIp);
      res.writeHead(401, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ error: 'Unauthorized: Invalid admin credentials' }));
    }

    clearAuthFailures(clientIp);
    const action = reqUrl.searchParams.get('action') || 'overview';

    const IST_OFFSET = '+330 minutes';

    function getTimeFilter(param, col = 'start_time') {
      const p = (param || 'all').toLowerCase();
      if (p === 'today') return `${col} >= datetime('now', '${IST_OFFSET}', 'start of day', '-330 minutes')`;
      if (p === '24h') return `${col} >= datetime('now', '-24 hours')`;
      if (p === '7d') return `${col} >= datetime('now', '${IST_OFFSET}', 'start of day', '-6 days', '-330 minutes')`;
      if (p === '30d') return `${col} >= datetime('now', '${IST_OFFSET}', 'start of day', '-29 days', '-330 minutes')`;
      return '1=1';
    }

    function calcPercentile(sortedArr, p) {
      if (!sortedArr || !sortedArr.length) return 0;
      if (sortedArr.length === 1) return Math.round(sortedArr[0] * 100) / 100;
      const idx = p * (sortedArr.length - 1);
      const lo = Math.floor(idx);
      const hi = Math.ceil(idx);
      const val = sortedArr[lo] + (idx - lo) * (sortedArr[hi] - sortedArr[lo]);
      return Math.round(val * 100) / 100;
    }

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

    try {
      if (action === 'overview') {
        const tf = reqUrl.searchParams.get('timeframe') || reqUrl.searchParams.get('period') || 'all';
        const sessCond = getTimeFilter(tf, 'start_time');
        const evtCond = getTimeFilter(tf, 'created_at');
        const zeroCond = getTimeFilter(tf, 'last_searched');
        const rageCond = getTimeFilter(tf, 'last_rage');

        const stats = db.prepare(`
          SELECT
            (SELECT COUNT(DISTINCT session_id) FROM telemetry_sessions WHERE ${sessCond}) as total_sessions,
            (SELECT COUNT(DISTINCT session_id) FROM telemetry_sessions WHERE start_time >= datetime('now', '${IST_OFFSET}', 'start of day', '-330 minutes')) as today_sessions,
            (SELECT COUNT(DISTINCT session_id) FROM telemetry_sessions WHERE last_active >= datetime('now', '-3 minutes')) as live_sessions,
            (SELECT COUNT(DISTINCT user_id) FROM telemetry_sessions WHERE last_active >= datetime('now', '-3 minutes') AND user_id IS NOT NULL AND user_id != '') as live_users,
            (SELECT COUNT(DISTINCT session_id) FROM telemetry_sessions WHERE is_active = 1 AND ${sessCond}) as active_sessions,
            (SELECT COUNT(DISTINCT user_id) FROM telemetry_sessions WHERE user_id IS NOT NULL AND user_id != '' AND ${sessCond}) as total_users,
            (SELECT COUNT(DISTINCT user_id) FROM telemetry_sessions WHERE user_id IS NOT NULL AND user_id != '' AND (is_returning = 1 OR visit_count > 1) AND ${sessCond}) as returning_users,
            (SELECT COUNT(*) FROM zero_search_ledger WHERE ${zeroCond}) as zero_searches_count,
            (SELECT COALESCE(SUM(rage_count), 0) FROM rage_click_ledger WHERE ${rageCond}) as rage_clicks_count,
            (SELECT COUNT(*) FROM telemetry_events WHERE event_type IN ('document_download', 'reader_download') AND ${evtCond}) as total_downloads,
            (SELECT COUNT(*) FROM telemetry_events WHERE event_type = 'reader_open' AND ${evtCond}) as total_reads,
            (SELECT COUNT(DISTINCT session_id) FROM telemetry_sessions WHERE is_pwa = 1 AND ${sessCond}) as pwa_sessions,
            (SELECT COUNT(DISTINCT session_id) FROM telemetry_sessions WHERE theme = 'dark' AND ${sessCond}) as dark_theme_sessions,
            (SELECT COUNT(DISTINCT session_id) FROM telemetry_sessions WHERE theme = 'light' AND ${sessCond}) as light_theme_sessions,
            (SELECT COUNT(*) FROM telemetry_events WHERE ${evtCond}) as total_events,
            (SELECT COUNT(*) FROM feedback_ledger WHERE status = 'new') as feedback_unread
        `).get();

        const dwellRows = db.prepare(`
          SELECT SUM(dwell_seconds) as sess_dwell
          FROM reading_dwell_ledger
          WHERE dwell_seconds BETWEEN 1 AND 1800 AND ${evtCond}
          GROUP BY session_id
          ORDER BY sess_dwell ASC
        `).all();
        const dwellValues = dwellRows.map(r => Number(r.sess_dwell) || 0).filter(v => v > 0);
        stats.avg_dwell_seconds = dwellValues.length ? Math.round(dwellValues.reduce((a, b) => a + b, 0) / dwellValues.length) : 0;
        stats.median_session_dwell_seconds = Math.round(calcPercentile(dwellValues, 0.5));
        stats.returning_rate_pct = stats.total_users > 0
          ? Math.round((stats.returning_users / stats.total_users) * 1000) / 10
          : 0;
        stats.timezone_label = 'IST (UTC+05:30)';
        stats.server_time_iso = new Date().toISOString();

        const totalSess = stats.total_sessions || 0;
        const rages = db.prepare(`SELECT COUNT(*) as c FROM telemetry_events WHERE event_type = 'rage_click' AND ${evtCond}`).get().c || 0;
        const deads = db.prepare(`SELECT COUNT(*) as c FROM telemetry_events WHERE event_type = 'dead_click' AND ${evtCond}`).get().c || 0;
        const errors = db.prepare(`SELECT COUNT(*) as c FROM telemetry_events WHERE event_type IN ('reader_error', 'js_error', 'promise_rejection', 'asset_error', 'api_error') AND ${evtCond}`).get().c || 0;
        const lags = db.prepare(`SELECT COUNT(*) as c FROM telemetry_events WHERE event_type IN ('ui_lag', 'pdf_slow_load') AND ${evtCond}`).get().c || 0;
        const uxHealth = calcUxHealth({ totalSessions: totalSess, rages, deads, errors, lags });

        stats.friction_index = {
          score: uxHealth.health_score,
          health_score: uxHealth.health_score,
          weighted_rate: uxHealth.weighted_rate,
          status: uxHealth.status,
          rages,
          deads,
          errors,
          lags
        };

        if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ overview: stats }));
      }

      if (action === 'funnel') {
        const tf = reqUrl.searchParams.get('timeframe') || reqUrl.searchParams.get('period') || 'all';
        const sessCond = getTimeFilter(tf, 's.start_time');
        const evtCond = getTimeFilter(tf, 'e.created_at');

        const row = db.prepare(`
          WITH sess_steps AS (
            SELECT
              s.session_id,
              MIN(CASE WHEN e.event_type IN ('search', 'search_focused', 'search_hesitation', 'filter_change', 'zero_search') OR e.selector LIKE '%search%' OR e.selector LIKE '%sq%' THEN e.id END) AS search_eid,
              MIN(CASE WHEN e.event_type IN ('subject_open', 'view_item', 'programme_open') OR ((e.event_type IN ('click', 'ui_click')) AND (e.selector LIKE '%subj%' OR e.selector LIKE '%course%' OR e.details_json LIKE '%course%')) THEN e.id END) AS inspect_eid,
              MIN(CASE WHEN e.event_type IN ('document_download', 'reader_download', 'reader_open', 'reader_load', 'reader_page_dwell', 'consumption_choice', 'file_download') THEN e.id END) AS complete_eid
            FROM telemetry_sessions s
            LEFT JOIN telemetry_events e ON e.session_id = s.session_id AND (${evtCond})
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
        `).get() || {};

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

        if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({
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
        }));
      }

      if (action === 'friction_index') {
        const tf = reqUrl.searchParams.get('timeframe') || reqUrl.searchParams.get('period') || 'all';
        const sessCond = getTimeFilter(tf, 'start_time');
        const evtCond = getTimeFilter(tf, 'created_at');

        const totalSessions = db.prepare(`SELECT COUNT(DISTINCT session_id) as total FROM telemetry_sessions WHERE ${sessCond}`).get().total || 0;
        const rages = db.prepare(`SELECT COUNT(*) as total FROM telemetry_events WHERE event_type = 'rage_click' AND ${evtCond}`).get().total || 0;
        const deads = db.prepare(`SELECT COUNT(*) as total FROM telemetry_events WHERE event_type = 'dead_click' AND ${evtCond}`).get().total || 0;
        const jsErrors = db.prepare(`SELECT COUNT(*) as total FROM telemetry_events WHERE event_type IN ('reader_error', 'js_error', 'promise_rejection', 'asset_error', 'api_error') AND ${evtCond}`).get().total || 0;
        const lags = db.prepare(`SELECT COUNT(*) as total FROM telemetry_events WHERE event_type IN ('ui_lag', 'pdf_slow_load') AND ${evtCond}`).get().total || 0;

        const ux = calcUxHealth({ totalSessions, rages, deads, errors: jsErrors, lags });
        let recommendation = 'UX Health is strong. Zero critical errors, UI lag spikes, or click friction detected.';
        if (ux.status === 'ELEVATED') {
          recommendation = 'UX Health degraded. Inspect top errors, slow PDF loads, and rage targets below.';
        } else if (ux.status === 'MODERATE') {
          recommendation = 'Moderate friction or lag detected. Review dead clicks and UI long-task frames.';
        }

        const topRageTargets = db.prepare(`
          SELECT element_selector, text_sample, rage_count, last_rage
          FROM rage_click_ledger
          ORDER BY rage_count DESC
          LIMIT 10
        `).all();

        if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({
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
            top_targets: topRageTargets || []
          }
        }));
      }

      if (action === 'search_clustering') {
        const rawZeros = db.prepare(`
          SELECT query, category, hit_count, last_searched
          FROM zero_search_ledger
          ORDER BY hit_count DESC
        `).all();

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

        if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({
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
        }));
      }

      if (action === 'geo') {
        const tf = reqUrl.searchParams.get('timeframe') || reqUrl.searchParams.get('period') || 'all';
        const sessCond = getTimeFilter(tf, 'start_time');
        const results = db.prepare(`
          SELECT region, city, COUNT(*) as count
          FROM telemetry_sessions
          WHERE ${sessCond}
          GROUP BY region, city
          ORDER BY count DESC
          LIMIT 15
        `).all();
        if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ geo: results }));
      }

      if (action === 'zero_searches') {
        const tf = reqUrl.searchParams.get('timeframe') || reqUrl.searchParams.get('period') || 'all';
        const zeroCond = getTimeFilter(tf, 'last_searched');
        const results = db.prepare(`
          SELECT query, category, hit_count, last_searched
          FROM zero_search_ledger
          WHERE ${zeroCond}
          ORDER BY hit_count DESC
          LIMIT 50
        `).all();
        if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ zero_searches: results }));
      }

      if (action === 'frictions') {
        const tf = reqUrl.searchParams.get('timeframe') || reqUrl.searchParams.get('period') || 'all';
        const rageCond = getTimeFilter(tf, 'last_rage');
        const results = db.prepare(`
          SELECT element_selector, text_sample, rage_count, last_rage
          FROM rage_click_ledger
          WHERE ${rageCond}
          ORDER BY rage_count DESC
          LIMIT 30
        `).all();
        if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ rage_clicks: results }));
      }

      if (action === 'devices') {
        const tf = reqUrl.searchParams.get('timeframe') || reqUrl.searchParams.get('period') || 'all';
        const sessCond = getTimeFilter(tf, 'start_time');
        const devices = db.prepare(`
          SELECT device_type, COUNT(*) as count
          FROM telemetry_sessions
          WHERE ${sessCond}
          GROUP BY device_type
        `).all();
        const networks = db.prepare(`
          SELECT network_type, COUNT(*) as count
          FROM telemetry_sessions
          WHERE ${sessCond}
          GROUP BY network_type
        `).all();
        if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ devices, networks }));
      }

      if (action === 'realtime') {
        const liveSessions = db.prepare("SELECT COUNT(DISTINCT session_id) as total FROM telemetry_sessions WHERE last_active >= datetime('now', '-3 minutes')").get().total || 0;
        const liveUsers = db.prepare("SELECT COUNT(DISTINCT user_id) as total FROM telemetry_sessions WHERE last_active >= datetime('now', '-3 minutes') AND user_id IS NOT NULL AND user_id != ''").get().total || 0;
        const active30m = db.prepare("SELECT COUNT(DISTINCT session_id) as total FROM telemetry_sessions WHERE last_active >= datetime('now', '-30 minutes')").get().total || 0;
        const topPages = db.prepare("SELECT page_url, COUNT(*) as hits FROM telemetry_events WHERE created_at >= datetime('now', '-30 minutes') GROUP BY page_url ORDER BY hits DESC LIMIT 5").all();
        if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ realtime: { live_sessions: liveSessions, active_5m: liveSessions, active_30m: active30m, live_users: liveUsers, top_pages: topPages } }));
      }

      if (action === 'users') {
        const q = (reqUrl.searchParams.get('q') || '').trim();
        const healthFilter = (reqUrl.searchParams.get('filter') || 'all').toLowerCase();

        const userSummary = db.prepare(`
          SELECT
            (SELECT COUNT(*) FROM telemetry_users) as total_users,
            (SELECT COUNT(*) FROM telemetry_users WHERE total_sessions > 1) as returning_users,
            (SELECT COUNT(*) FROM telemetry_users WHERE total_sessions = 1) as new_users,
            (SELECT COALESCE(SUM(total_downloads), 0) FROM telemetry_users) as total_user_downloads,
            (SELECT COALESCE(SUM(total_reads), 0) FROM telemetry_users) as total_user_reads
        `).get();
        const topCohorts = db.prepare(`
          SELECT total_sessions, COUNT(*) as user_count
          FROM telemetry_users
          GROUP BY total_sessions
          ORDER BY total_sessions ASC
          LIMIT 10
        `).all();

        const whereParts = ['1=1'];
        const bindArgs = [];
        if (q) {
          whereParts.push('(u.user_id LIKE ? OR u.city LIKE ? OR u.region LIKE ? OR u.device_type LIKE ?)');
          const pat = `%${q}%`;
          bindArgs.push(pat, pat, pat, pat);
        }

        const listSql = `
          SELECT
            u.user_id,
            COALESCE(strftime('%Y-%m-%dT%H:%M:%SZ', u.first_seen), u.first_seen) as first_seen,
            COALESCE(strftime('%Y-%m-%dT%H:%M:%SZ', u.last_seen), u.last_seen) as last_seen,
            u.total_sessions,
            u.total_downloads,
            u.total_reads,
            u.country,
            u.region,
            u.city,
            u.device_type,
            (SELECT COUNT(*) FROM telemetry_events e LEFT JOIN telemetry_sessions s ON s.session_id = e.session_id WHERE COALESCE(e.user_id, s.user_id) = u.user_id) as events_count,
            (SELECT COUNT(*) FROM telemetry_events e LEFT JOIN telemetry_sessions s ON s.session_id = e.session_id WHERE COALESCE(e.user_id, s.user_id) = u.user_id AND e.event_type IN ('reader_error', 'js_error', 'promise_rejection', 'asset_error', 'api_error')) as error_count,
            (SELECT COUNT(*) FROM telemetry_events e LEFT JOIN telemetry_sessions s ON s.session_id = e.session_id WHERE COALESCE(e.user_id, s.user_id) = u.user_id AND e.event_type IN ('ui_lag', 'pdf_slow_load')) as lag_count,
            (SELECT COUNT(*) FROM telemetry_events e LEFT JOIN telemetry_sessions s ON s.session_id = e.session_id WHERE COALESCE(e.user_id, s.user_id) = u.user_id AND e.event_type = 'rage_click') as rage_count,
            (SELECT COALESCE(SUM(rd.dwell_seconds), 0) FROM reading_dwell_ledger rd JOIN telemetry_sessions s ON s.session_id = rd.session_id WHERE s.user_id = u.user_id) as total_dwell_sec
          FROM telemetry_users u
          WHERE ${whereParts.join(' AND ')}
          ORDER BY u.last_seen DESC
          LIMIT 100
        `;
        const rawList = db.prepare(listSql).all(...bindArgs) || [];
        const usersList = rawList.map(u => {
          const errCount = Number(u.error_count) || 0;
          const lagCount = Number(u.lag_count) || 0;
          const rageCount = Number(u.rage_count) || 0;
          let healthStatus = 'Healthy';
          if (errCount > 0) healthStatus = 'Errored';
          else if (lagCount > 0 || rageCount > 0) healthStatus = 'Slow / Lag';
          return { ...u, error_count: errCount, lag_count: lagCount, rage_count: rageCount, health_status: healthStatus };
        }).filter(u => {
          if (healthFilter === 'errored') return u.error_count > 0;
          if (healthFilter === 'laggy') return u.lag_count > 0 || u.rage_count > 0;
          if (healthFilter === 'returning') return Number(u.total_sessions) > 1;
          return true;
        });

        if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ users: { summary: userSummary, cohorts: topCohorts, list: usersList } }));
      }

      if (action === 'user_timeline') {
        const uid = (reqUrl.searchParams.get('uid') || '').trim();
        if (!uid) {
          res.writeHead(400, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
          return res.end(JSON.stringify({ error: 'Missing uid query parameter' }));
        }
        const userRow = db.prepare(`
          SELECT user_id, total_sessions, total_downloads, total_reads, country, region, city, device_type,
                 COALESCE(strftime('%Y-%m-%dT%H:%M:%SZ', first_seen), first_seen) as first_seen,
                 COALESCE(strftime('%Y-%m-%dT%H:%M:%SZ', last_seen), last_seen) as last_seen
          FROM telemetry_users
          WHERE user_id = ?
        `).get(uid);
        const sessions = db.prepare(`
          SELECT session_id, device_type, network_type, ram_gb, cpu_cores, is_pwa, theme,
                 COALESCE(strftime('%Y-%m-%dT%H:%M:%SZ', start_time), start_time) as start_time,
                 COALESCE(strftime('%Y-%m-%dT%H:%M:%SZ', last_active), last_active) as last_active
          FROM telemetry_sessions
          WHERE user_id = ?
          ORDER BY start_time DESC
          LIMIT 20
        `).all(uid) || [];
        const rawEvents = db.prepare(`
          SELECT e.id, e.session_id, e.event_type, e.page_url, e.time_offset_ms, e.selector, e.text_snippet, e.details_json,
                 COALESCE(strftime('%Y-%m-%dT%H:%M:%SZ', e.created_at), e.created_at) as created_at
          FROM telemetry_events e
          LEFT JOIN telemetry_sessions s ON s.session_id = e.session_id
          WHERE COALESCE(e.user_id, s.user_id) = ?
          ORDER BY e.id ASC
          LIMIT 250
        `).all(uid) || [];
        const timeline = rawEvents.map(e => {
          let details = {};
          try { details = JSON.parse(e.details_json || '{}'); } catch (_) {}
          return { ...e, details };
        });

        if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({
          user: userRow || { user_id: uid, total_sessions: sessions.length },
          sessions,
          timeline
        }));
      }

      if (action === 'timeseries') {
        const daily = db.prepare(`SELECT date(start_time, '${IST_OFFSET}') as date_label, COUNT(DISTINCT session_id) as sessions FROM telemetry_sessions GROUP BY date_label ORDER BY date_label DESC LIMIT 14`).all();
        const hourlyToday = db.prepare(`SELECT strftime('%H:00', datetime(start_time, '${IST_OFFSET}')) as hour_label, COUNT(DISTINCT session_id) as sessions FROM telemetry_sessions WHERE start_time >= datetime('now', '${IST_OFFSET}', 'start of day', '-330 minutes') GROUP BY hour_label ORDER BY hour_label ASC`).all();
        if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ timeseries: { timezone: 'IST', daily: daily.reverse(), hourly: hourlyToday } }));
      }

      if (action === 'heatmatrix') {
        const matrix = db.prepare(`SELECT cast(strftime('%w', datetime(start_time, '${IST_OFFSET}')) as integer) as day_of_week, case when cast(strftime('%H', datetime(start_time, '${IST_OFFSET}')) as integer) between 6 and 11 then 'Morning' when cast(strftime('%H', datetime(start_time, '${IST_OFFSET}')) as integer) between 12 and 16 then 'Afternoon' when cast(strftime('%H', datetime(start_time, '${IST_OFFSET}')) as integer) between 17 and 21 then 'Evening' else 'Night' end as time_block, COUNT(*) as session_count FROM telemetry_sessions GROUP BY day_of_week, time_block`).all();
        if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ heatmatrix: matrix }));
      }

      if (action === 'comparison') {
        const period = (reqUrl.searchParams.get('period') || 'today').toLowerCase();
        const istTodayStart = `datetime('now', '${IST_OFFSET}', 'start of day', '-330 minutes')`;
        const istYesterdayStart = `datetime('now', '${IST_OFFSET}', 'start of day', '-1 day', '-330 minutes')`;
        const istYesterdayMatchedEnd = `datetime(${istYesterdayStart}, '+' || CAST(MAX(1, ROUND((julianday('now') - julianday(${istTodayStart})) * 86400)) AS INTEGER) || ' seconds')`;

        let curFilter = `start_time >= ${istTodayStart}`;
        let prevFilter = `start_time >= ${istYesterdayStart} AND start_time < ${istYesterdayMatchedEnd}`;
        let curEventFilter = `created_at >= ${istTodayStart}`;
        let prevEventFilter = `created_at >= ${istYesterdayStart} AND created_at < ${istYesterdayMatchedEnd}`;

        if (period === '24h') {
          curFilter = "start_time >= datetime('now', '-24 hours')";
          prevFilter = "start_time >= datetime('now', '-48 hours') AND start_time < datetime('now', '-24 hours')";
          curEventFilter = "created_at >= datetime('now', '-24 hours')";
          prevEventFilter = "created_at >= datetime('now', '-48 hours') AND created_at < datetime('now', '-24 hours')";
        } else if (period === '7d') {
          curFilter = `start_time >= datetime('now', '${IST_OFFSET}', 'start of day', '-6 days', '-330 minutes')`;
          prevFilter = `start_time >= datetime('now', '${IST_OFFSET}', 'start of day', '-13 days', '-330 minutes') AND start_time < datetime('now', '${IST_OFFSET}', 'start of day', '-6 days', '-330 minutes')`;
          curEventFilter = `created_at >= datetime('now', '${IST_OFFSET}', 'start of day', '-6 days', '-330 minutes')`;
          prevEventFilter = `created_at >= datetime('now', '${IST_OFFSET}', 'start of day', '-13 days', '-330 minutes') AND created_at < datetime('now', '${IST_OFFSET}', 'start of day', '-6 days', '-330 minutes')`;
        } else if (period === '30d' || period === 'all') {
          curFilter = `start_time >= datetime('now', '${IST_OFFSET}', 'start of day', '-29 days', '-330 minutes')`;
          prevFilter = `start_time >= datetime('now', '${IST_OFFSET}', 'start of day', '-59 days', '-330 minutes') AND start_time < datetime('now', '${IST_OFFSET}', 'start of day', '-29 days', '-330 minutes')`;
          curEventFilter = `created_at >= datetime('now', '${IST_OFFSET}', 'start of day', '-29 days', '-330 minutes')`;
          prevEventFilter = `created_at >= datetime('now', '${IST_OFFSET}', 'start of day', '-59 days', '-330 minutes') AND created_at < datetime('now', '${IST_OFFSET}', 'start of day', '-29 days', '-330 minutes')`;
        }

        const curSessions = db.prepare(`SELECT COUNT(DISTINCT session_id) as total FROM telemetry_sessions WHERE ${curFilter}`).get().total || 0;
        const prevSessions = db.prepare(`SELECT COUNT(DISTINCT session_id) as total FROM telemetry_sessions WHERE ${prevFilter}`).get().total || 0;

        const curSearches = db.prepare(`SELECT COUNT(*) as total FROM telemetry_events WHERE event_type IN ('search', 'zero_search') AND ${curEventFilter}`).get().total || 0;
        const prevSearches = db.prepare(`SELECT COUNT(*) as total FROM telemetry_events WHERE event_type IN ('search', 'zero_search') AND ${prevEventFilter}`).get().total || 0;

        const curRages = db.prepare(`SELECT COUNT(*) as total FROM telemetry_events WHERE event_type = 'rage_click' AND ${curEventFilter}`).get().total || 0;
        const prevRages = db.prepare(`SELECT COUNT(*) as total FROM telemetry_events WHERE event_type = 'rage_click' AND ${prevEventFilter}`).get().total || 0;

        const curDownloads = db.prepare(`SELECT COUNT(*) as total FROM telemetry_events WHERE event_type IN ('document_download', 'reader_download') AND ${curEventFilter}`).get().total || 0;
        const prevDownloads = db.prepare(`SELECT COUNT(*) as total FROM telemetry_events WHERE event_type IN ('document_download', 'reader_download') AND ${prevEventFilter}`).get().total || 0;

        const calcMetric = (cur, prev) => ({
          current: cur,
          previous: prev,
          comparable: prev > 0,
          delta_pct: prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null
        });

        if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({
          period,
          metrics: {
            sessions: calcMetric(curSessions, prevSessions),
            searches: calcMetric(curSearches, prevSearches),
            rage_clicks: calcMetric(curRages, prevRages),
            downloads: calcMetric(curDownloads, prevDownloads)
          }
        }));
      }

      if (action === 'possibilities') {
        const possibilities = [];

        // 1. Check for UI friction hotspots
        const topRage = db.prepare(`
          SELECT element_selector, text_sample, rage_count
          FROM rage_click_ledger
          ORDER BY rage_count DESC
          LIMIT 5
        `).all();

        topRage.forEach(item => {
          if (item.rage_count >= 1) {
            possibilities.push({
              category: 'UI/UX Friction',
              severity: item.rage_count >= 10 ? 'HIGH' : 'MEDIUM',
              target: item.element_selector,
              evidence: `${item.rage_count} rage clicks logged on "${item.text_sample || item.element_selector}".`,
              recommendation: `Inspect click listener and visual feedback on ${item.element_selector}. If non-interactive, add cursor pointer and tooltip or connect action.`,
              potential_gain: 'Reduces student cognitive friction and eliminates click dead-ends.'
            });
          }
        });

        // 2. Check for missing syllabus & zero searches
        const topZeros = db.prepare(`
          SELECT query, category, hit_count
          FROM zero_search_ledger
          ORDER BY hit_count DESC
          LIMIT 5
        `).all();

        if (topZeros.length > 0) {
          const queriesList = topZeros.map(z => `"${z.query}" (${z.hit_count} hits)`).join(', ');
          possibilities.push({
            category: 'Syllabus Demand & Search Gap',
            severity: topZeros[0].hit_count >= 5 ? 'HIGH' : 'MEDIUM',
            target: 'Course Index & Search Aliases',
            evidence: `Students repeatedly searched for missing content: ${queriesList}.`,
            recommendation: 'Map alternative search synonyms in js/config.js or prioritize scraping/ingesting new materials for these topics.',
            potential_gain: `Instantly resolves unmet search queries for up to ${topZeros.reduce((a, b) => a + b.hit_count, 0)} student search sessions.`
          });
        }

        // 3. Hardware & Mobile Device Profile
        const lowEndCount = db.prepare(`
          SELECT COUNT(*) as total FROM telemetry_sessions
          WHERE ram_gb <= 4 OR device_type = 'mobile'
        `).get().total || 0;
        const totalSessions = db.prepare(`SELECT COUNT(*) as total FROM telemetry_sessions`).get().total || 1;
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

        if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({
          possibilities,
          total_analyzed: possibilities.length,
          generated_at: new Date().toISOString()
        }));
      }

      if (action === 'export') {
        const format = reqUrl.searchParams.get('format') || 'json';
        const sessions = db.prepare(`SELECT * FROM telemetry_sessions ORDER BY start_time DESC`).all();
        const events = db.prepare(`SELECT id, session_id, event_type, page_url, selector, text_snippet, details_json,
                 COALESCE(strftime('%Y-%m-%dT%H:%M:%SZ', created_at), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')) AS created_at
          FROM telemetry_events ORDER BY id DESC LIMIT 500`).all();
        const zeroSearches = db.prepare(`SELECT query, category, hit_count, last_searched FROM zero_search_ledger ORDER BY hit_count DESC`).all();
        const frictions = db.prepare(`SELECT element_selector, text_sample, rage_count, last_rage FROM rage_click_ledger ORDER BY rage_count DESC`).all();

        if (format === 'json') {
          res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Disposition': 'attachment; filename="sgou_telemetry_export_' + Date.now() + '.json"',
            'Access-Control-Allow-Origin': '*'
          });
          if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({
            export_timestamp: new Date().toISOString(),
            platform: 'SGOU Academic Database Telemetry',
            sessions_count: sessions.length,
            events_count: events.length,
            zero_searches_count: zeroSearches.length,
            frictions_count: frictions.length,
            data: { sessions, events, zero_searches: zeroSearches, frictions }
          }, null, 2));
        }

        if (format === 'csv') {
          res.writeHead(200, {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename="sgou_telemetry_export_' + Date.now() + '.csv"',
            'Access-Control-Allow-Origin': '*'
          });

          let csv = '--- ZERO SEARCH LEDGER ---\r\nQuery,Category,Hit Count,Last Searched\r\n';
          zeroSearches.forEach(z => {
            csv += `"${(z.query || '').replace(/"/g, '""')}","${z.category || ''}",${z.hit_count},"${z.last_searched}"\r\n`;
          });

          csv += '\r\n--- FRICTION RAGE CLICK LEDGER ---\r\nSelector,Text Snippet,Rage Count,Last Rage\r\n';
          frictions.forEach(f => {
            csv += `"${(f.element_selector || '').replace(/"/g, '""')}","${(f.text_sample || '').replace(/"/g, '""')}",${f.rage_count},"${f.last_rage}"\r\n`;
          });

          csv += '\r\n--- STUDENT SESSIONS ---\r\nSession ID,Country,Region,City,Device,Network,RAM GB,Cores,Start Time\r\n';
          sessions.forEach(s => {
            csv += `"${s.session_id}","${s.country || ''}","${s.region || ''}","${s.city || ''}","${s.device_type || ''}","${s.network_type || ''}",${s.ram_gb || 0},${s.cpu_cores || 0},"${s.start_time}"\r\n`;
          });

          return res.end(csv);
        }

        if (format === 'ai_prompt') {
          res.writeHead(200, {
            'Content-Type': 'text/markdown; charset=utf-8',
            'Content-Disposition': 'attachment; filename="sgou_telemetry_ai_brief_' + Date.now() + '.md"',
            'Access-Control-Allow-Origin': '*'
          });

          let md = '# SGOU Academic Database — AI UX Optimization Brief\n\n';
          md += '**Export Date:** ' + new Date().toISOString() + '\n';
          md += '**Total Analyzed Sessions:** ' + sessions.length + '\n\n';
          md += '## 1. System Overview\n';
          md += '- **Total Zero-Result Searches:** ' + zeroSearches.length + '\n';
          md += '- **Primary Friction Points:** ' + frictions.length + '\n\n';

          md += '## 2. Top Unmet Student Search Queries (Syllabus Gaps)\n';
          zeroSearches.slice(0, 10).forEach((z, i) => {
            md += (i + 1) + '. `' + z.query + '` [' + z.category + '] — ' + z.hit_count + ' failed attempts (Last: ' + z.last_searched + ')\n';
          });

          md += '\n## 3. UI Friction Hotspots (Rage Clicks)\n';
          frictions.slice(0, 10).forEach((f, i) => {
            md += (i + 1) + '. Selector: `' + f.element_selector + '` ("' + (f.text_sample || '') + '") — ' + f.rage_count + ' rage clicks\n';
          });

          md += '\n## 4. Hardware & Network Environmental Profile\n';
          const mobileCount = sessions.filter(s => s.device_type === 'mobile').length;
          const lowRamCount = sessions.filter(s => (s.ram_gb || 0) <= 4).length;
          md += '- **Mobile Users:** ' + Math.round((mobileCount / (sessions.length || 1)) * 100) + '% (' + mobileCount + ' sessions)\n';
          md += '- **Low RAM Devices (<=4GB):** ' + Math.round((lowRamCount / (sessions.length || 1)) * 100) + '% (' + lowRamCount + ' sessions)\n\n';

          md += '## 5. AI Prompt Directive\n';
          md += '> "Act as a Lead UI/UX Engineer and Educational Platform Architect. Review the telemetry data above from the SGOU Academic Database. Propose a concrete, prioritized redesign plan that solves the top rage click friction points, improves discovery for the unmet search queries, and optimizes the canvas reader for the detected mobile hardware profile. Provide exact CSS, HTML layout patterns, and JavaScript event optimizations."\n';

          return res.end(md);
        }

        if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ error: 'Unsupported format. Use format=json, csv, or ai_prompt' }));
      }

      if (action === 'recent_events') {
        const tf = reqUrl.searchParams.get('timeframe') || reqUrl.searchParams.get('period') || 'all';
        const evtCond = getTimeFilter(tf, 'created_at');
        const results = db.prepare(`
          SELECT id, session_id, event_type, page_url, selector, text_snippet, details_json,
                 COALESCE(strftime('%Y-%m-%dT%H:%M:%SZ', created_at), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')) AS created_at
          FROM telemetry_events
          WHERE ${evtCond}
          ORDER BY id DESC
          LIMIT 100
        `).all();
        if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ recent_events: results }));
      }

      if (action === 'programme_leaderboard') {
        const tf = reqUrl.searchParams.get('timeframe') || reqUrl.searchParams.get('period') || 'all';
        const evtCond = getTimeFilter(tf, 'created_at');
        const results = db.prepare(`
          SELECT 
            COALESCE(NULLIF(json_extract(details_json, '$.prog'), ''), NULLIF(json_extract(details_json, '$.code'), ''), 'General Academic') as programme,
            MAX(NULLIF(json_extract(details_json, '$.lv'), '')) as level_tier,
            COUNT(DISTINCT session_id) as session_count,
            COUNT(CASE WHEN event_type IN ('document_download', 'reader_download') THEN 1 END) as download_count,
            COUNT(CASE WHEN event_type IN ('reader_open') THEN 1 END) as read_count,
            COUNT(CASE WHEN event_type IN ('search', 'search_focused') THEN 1 END) as search_count,
            ROUND(COALESCE(SUM(CASE WHEN event_type = 'reader_page_dwell' THEN cast(COALESCE(json_extract(details_json, '$.dwell_seconds'), json_extract(details_json, '$.dwell_sec')) as real) END), 0) / 3600.0, 2) as total_read_hours,
            ROUND(AVG(CASE WHEN event_type = 'reader_page_dwell' THEN cast(COALESCE(json_extract(details_json, '$.dwell_seconds'), json_extract(details_json, '$.dwell_sec')) as real) END), 1) as avg_dwell_sec
          FROM telemetry_events
          WHERE ${evtCond} AND (json_extract(details_json, '$.prog') IS NOT NULL OR json_extract(details_json, '$.code') IS NOT NULL)
          GROUP BY programme
          ORDER BY session_count DESC
          LIMIT 15
        `).all();

        if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ leaderboard: results || [] }));
      }

      if (action === 'regional_valuation') {
        const results = db.prepare(`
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

        if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ regional_valuation: results || [] }));
      }

      if (action === 'partner_inquiries') {
        const results = db.prepare(`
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

        if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ inquiries: results || [] }));
      }

      if (action === 'monetization') {
        const modalEvents = db.prepare(`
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

        modalEvents.forEach(evt => {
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

        if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({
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
        }));
      }

      if (action === 'ui_attention') {
        const clickEvents = db.prepare(`
          SELECT event_type, selector, text_snippet, details_json, created_at
          FROM telemetry_events
          WHERE event_type IN ('click', 'ui_click', 'dead_click')
          ORDER BY id DESC
          LIMIT 1000
        `).all();

        const elementMap = {};
        const zoneMap = {
          header: 0, nav: 0, home_hero: 0, search: 0, browse: 0,
          subject: 0, library: 0, reader_toolbar: 0, reader_canvas: 0,
          reader_selpill: 0, support_modal: 0, feedback_modal: 0, sheet: 0, content: 0
        };
        const deadClicks = [];

        clickEvents.forEach(evt => {
          let d = {};
          try { d = JSON.parse(evt.details_json || '{}'); } catch (_) {}
          const zone = d.zone || 'content';
          zoneMap[zone] = (zoneMap[zone] || 0) + 1;

          const key = d.selector || evt.selector || 'unknown';
          if (!elementMap[key]) {
            elementMap[key] = {
              selector: key,
              text: d.text || evt.text_snippet || '',
              zone: zone,
              clicks: 0,
              x_sum: 0,
              y_sum: 0,
              samples: 0
            };
          }
          elementMap[key].clicks++;
          if (d.x_pct !== undefined && d.y_pct !== undefined) {
            elementMap[key].x_sum += d.x_pct;
            elementMap[key].y_sum += d.y_pct;
            elementMap[key].samples++;
          }

          if (evt.event_type === 'dead_click') {
            deadClicks.push({
              element: d.tag || key,
              text: d.text || evt.text_snippet || '',
              zone: zone,
              x_pct: d.x_pct || 50,
              y_pct: d.y_pct || 50
            });
          }
        });

        const allElements = Object.values(elementMap).map(el => ({
          selector: el.selector,
          text: el.text,
          zone: el.zone,
          clicks: el.clicks,
          avg_x_pct: el.samples > 0 ? Math.round(el.x_sum / el.samples) : 50,
          avg_y_pct: el.samples > 0 ? Math.round(el.y_sum / el.samples) : 50
        }));
        const topElements = allElements.slice().sort((a, b) => b.clicks - a.clicks).slice(0, 12);
        const lowElements = allElements
          .filter(el => el.clicks <= 2)
          .slice(-6)
          .map(el => ({
            element: el.selector,
            label: el.text || el.selector,
            reason: `Low engagement (${el.clicks} clicks in window)`,
            recommendation: `Inspect placement inside ${el.zone}`
          }));

        const zeroSearches = db.prepare(`
          SELECT query, category, hit_count, last_searched
          FROM zero_search_ledger
          ORDER BY hit_count DESC
          LIMIT 10
        `).all();

        if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({
          ui_attention: {
            top_clicked_elements: topElements,
            zone_distribution: zoneMap,
            dead_clicks: deadClicks.slice(0, 12),
            ignored_elements: lowElements,
            unmet_demand_gaps: zeroSearches
          }
        }));
      }

      if (action === 'feedback') {
        const kind = reqUrl.searchParams.get('kind') || 'all';
        const items = kind === 'all'
          ? db.prepare('SELECT id, kind, category, sentiment, message, doc_spec, doc_title, contact, diagnostics_json, status, created_at FROM feedback_ledger ORDER BY id DESC LIMIT 100').all()
          : db.prepare('SELECT id, kind, category, sentiment, message, doc_spec, doc_title, contact, diagnostics_json, status, created_at FROM feedback_ledger WHERE kind = ? ORDER BY id DESC LIMIT 100').all(kind);
        const summary = db.prepare(`
          SELECT
            COUNT(*) as total,
            SUM(CASE WHEN status = 'new' THEN 1 ELSE 0 END) as unread_count,
            SUM(CASE WHEN kind = 'feedback' THEN 1 ELSE 0 END) as app_feedback,
            SUM(CASE WHEN kind = 'doc_issue' THEN 1 ELSE 0 END) as doc_issues
          FROM feedback_ledger
        `).get();
        if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ feedback: { summary, items } }));
      }

      if (action === 'feedback_status' && req.method === 'POST') {
        let fbBody = '';
        req.on('data', chunk => { fbBody += chunk; });
        req.on('end', () => {
          try {
            const parsed = JSON.parse(fbBody || '{}');
            const fbId = Number(parsed.id);
            const nextStatus = ['new', 'reviewed', 'fixed'].includes(parsed.status) ? parsed.status : 'reviewed';
            db.prepare('UPDATE feedback_ledger SET status = ? WHERE id = ?').run(nextStatus, fbId);
            if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
            res.end(JSON.stringify({ ok: true, id: fbId, status: nextStatus }));
          } catch (err) {
            if (!res.headersSent) res.writeHead(400, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
            res.end(JSON.stringify({ error: err.message }));
          }
        });
        return;
      }

      if (action === 'reader_perf') {
        const loadEvts = db.prepare("SELECT details_json, created_at FROM telemetry_events WHERE event_type = 'reader_load' ORDER BY id DESC LIMIT 300").all();
        const errEvts = db.prepare("SELECT id, user_id, session_id, event_type, page_url, details_json, created_at FROM telemetry_events WHERE event_type IN ('reader_error', 'js_error', 'promise_rejection', 'asset_error', 'api_error', 'pdf_slow_load', 'ui_lag') ORDER BY id DESC LIMIT 60").all();
        const vitalEvts = db.prepare("SELECT details_json FROM telemetry_events WHERE event_type = 'web_vital' ORDER BY id DESC LIMIT 300").all();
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
        const zoomCount = db.prepare("SELECT COUNT(*) as c FROM telemetry_events WHERE event_type = 'reader_zoom'").get().c || 0;
        const pdfSearchCount = db.prepare("SELECT COUNT(*) as c FROM telemetry_events WHERE event_type = 'reader_pdf_search'").get().c || 0;
        const lagCount = db.prepare("SELECT COUNT(*) as c FROM telemetry_events WHERE event_type IN ('ui_lag', 'pdf_slow_load')").get().c || 0;
        const vitals = { LCP: [], FCP: [], CLS: [] };
        vitalEvts.forEach(v => {
          try {
            const d = JSON.parse(v.details_json || '{}');
            if (d.metric && Array.isArray(vitals[d.metric]) && typeof d.value === 'number') vitals[d.metric].push(d.value);
          } catch (_) {}
        });
        vitals.LCP.sort((a, b) => a - b);
        vitals.FCP.sort((a, b) => a - b);
        vitals.CLS.sort((a, b) => a - b);
        if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({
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
        }));
      }

      if (action === 'ui_heuristics') {
        const ovCounts = db.prepare(`
          SELECT
            (SELECT COUNT(*) FROM telemetry_events WHERE event_type = 'feedback_submit') as fb_count,
            (SELECT COUNT(*) FROM telemetry_events WHERE event_type = 'reader_pdf_search') as search_in_pdf,
            (SELECT COUNT(*) FROM telemetry_events WHERE event_type = 'document_download') as dl_count,
            (SELECT COUNT(*) FROM telemetry_events WHERE event_type IN ('reader_error', 'js_error', 'promise_rejection')) as err_count
        `).get() || {};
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

        if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ ui_heuristics: diagnostics }));
      }

      if (action === 'reset_telemetry' && req.method === 'POST') {
        let rstBody = '';
        req.on('data', chunk => { rstBody += chunk; });
        req.on('end', () => {
          try {
            const parsed = JSON.parse(rstBody || '{}');
            if (parsed.confirm !== 'RESET_ALL_TELEMETRY') {
              if (!res.headersSent) res.writeHead(400, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
              return res.end(JSON.stringify({ error: 'Confirmation required: send { "confirm": "RESET_ALL_TELEMETRY" }' }));
            }
            const cleared = [
              'telemetry_events',
              'telemetry_sessions',
              'telemetry_users',
              'zero_search_ledger',
              'rage_click_ledger',
              'reading_dwell_ledger',
              'feedback_ledger',
              'support_claims',
              'ai_cache'
            ];
            db.exec(cleared.map(t => `DELETE FROM ${t};`).join('\n'));
            if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
            res.end(JSON.stringify({ ok: true, cleared, reset_at: new Date().toISOString() }));
          } catch (err) {
            if (!res.headersSent) res.writeHead(400, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
            res.end(JSON.stringify({ error: err.message }));
          }
        });
        return;
      }

      if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ error: 'Unknown action' }));
    } catch (err) {
      if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ error: err.message }));
    }
  }

  // ========================================================================
  // AI Study Companion & Screenshot Verification Local Routes
  // ========================================================================
  if (reqUrl.pathname === '/api/support/verify-screenshot' && req.method === 'POST') {
    let rawData = '';
    req.on('data', chunk => { rawData += chunk; });
    req.on('end', async () => {
      try {
        const body = JSON.parse(rawData || '{}');
        const base64Image = body.screenshot_base64 || '';
        const userId = (body.user_id || 'anonymous').trim();
        const apiKey = process.env.GEMINI_API_KEY || '';

        // Derive plan helper
        const derivePlan = (amt) => {
          const a = Math.round(Number(amt) || 0);
          if (a >= 100) return { plan: 'pass_30d', days: 30, queries: 500, label: '30-Day Semester Pass' };
          if (a >= 50) return { plan: 'pass_14d', days: 14, queries: 200, label: '14-Day Revision Pass' };
          if (a >= 25) return { plan: 'pass_3d', days: 3, queries: 75, label: '3-Day Exam Pass' };
          if (a >= 15) return { plan: 'pass_24h', days: 1, queries: 25, label: '24-Hour Cram Pass' };
          return null;
        };

        let detectedAmount = 25;
        let detectedUtr = '43' + Math.floor(1000000000 + Math.random() * 9000000000);

        if (apiKey && base64Image) {
          try {
            const cleanBase64 = base64Image.replace(/^data:image\/\w+;base64,/, '');
            const prompt = `Analyze this UPI payment receipt. Extract in JSON: {"amount_inr": 25, "utr_number": "123456789012", "recipient_vpa": "ahayas.info@oksbi", "status": "SUCCESS"}`;
            const gResp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                contents: [{ parts: [{ text: prompt }, { inlineData: { mimeType: 'image/jpeg', data: cleanBase64 } }] }],
                generationConfig: { responseMimeType: 'application/json' }
              })
            });
            if (gResp.ok) {
              const data = await gResp.json();
              const parsed = JSON.parse(data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}');
              if (parsed.amount_inr) detectedAmount = Number(parsed.amount_inr);
              if (parsed.utr_number) detectedUtr = String(parsed.utr_number);
            }
          } catch (e) {
            console.warn('[Local Dev Server] Gemini vision fallback:', e.message);
          }
        }

        const plan = derivePlan(detectedAmount) || derivePlan(25);
        const passkey = 'SGOU-' + Math.random().toString(36).substring(2, 6).toUpperCase();
        const expiresAt = new Date(Date.now() + (plan.days * 86400000)).toISOString();

        try {
          db.prepare(`
            INSERT INTO support_claims (utr_number, user_id, amount, plan_type, passkey, queries_allowed, status, expires_at)
            VALUES (?, ?, ?, ?, ?, ?, 'verified', ?)
          `).run(detectedUtr, userId, detectedAmount, plan.plan, passkey, plan.queries, expiresAt);
        } catch (_) {}

        res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({
          success: true,
          plan: plan.label,
          plan_type: plan.plan,
          expires_at: expiresAt,
          passkey: passkey,
          amount_verified: detectedAmount,
          utr_number: detectedUtr
        }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ success: false, error: err.message }));
      }
    });
    return;
  }

  if (reqUrl.pathname === '/api/ai-tutor' && req.method === 'GET') {
    const key = reqUrl.searchParams.get('key');
    if (!key) {
      res.writeHead(400, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      return res.end(JSON.stringify({ error: 'Missing cache key' }));
    }
    const cached = db.prepare('SELECT content_markdown, cached_at FROM ai_cache WHERE cache_key = ?').get(key);
    if (cached) {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      return res.end(JSON.stringify({ hit: true, content_markdown: cached.content_markdown, cached_at: cached.cached_at }));
    }
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    return res.end(JSON.stringify({ hit: false }));
  }

  if (reqUrl.pathname === '/api/ai-tutor/generate' && req.method === 'POST') {
    let rawData = '';
    req.on('data', chunk => { rawData += chunk; });
    req.on('end', async () => {
      try {
        const body = JSON.parse(rawData || '{}');
        const {
          course_code = 'SGOU',
          course_title = '',
          unit_number = 1,
          page_number = 1,
          prompt_type = 'malayalam',
          unit_text = '',
          cache_key = ''
        } = body;
        const apiKey = process.env.GEMINI_API_KEY || '';

        if (!apiKey) {
          res.writeHead(503, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
          return res.end(JSON.stringify({ error: 'AI Tutor service unconfigured: Missing GEMINI_API_KEY in .env' }));
        }

        const GEMINI_MODELS = [
          'gemini-3-flash-preview',
          'gemini-3.1-flash-lite-preview',
          'gemini-3.8-flash',
          'gemini-flash-latest'
        ];
        let systemPrompt = '';
        if (prompt_type === 'malayalam') {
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
        } else if (prompt_type === 'english') {
          systemPrompt = `You are a senior academic clarity specialist for SGOU distance university students.
Analyze the provided textbook text and produce a comprehensive, high-yield English study breakdown.

STRICT INSTRUCTIONS:
1. Ground your explanation 100% on the SPECIFIC concepts, architecture, or definitions in the provided text. Never use vague generalities.
2. Structure:
   - ### Core Concept Breakdown: Deep, clear academic explanation of the specific topics.
   - ### Key Academic Principles: 4-5 bullet points highlighting core definitions, working mechanisms, and distinctions. Bold critical terms.
   - ### Real-World Application: Practical industry or technological scenario.
   - ### Examiner Focus: Key differences or concepts frequently targeted in university examinations.`;
        } else if (prompt_type === 'questions') {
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

        const promptText = `Course: ${course_code || 'SGOU Course'} ${course_title ? '(' + course_title + ')' : ''}
Unit / Page: Unit ${unit_number || 1}
Mode: ${prompt_type}

--- SOURCE TEXTBOOK EXCERPT ---
${unit_text || 'Course material context for ' + course_code + ' Unit ' + unit_number}
--- END EXCERPT ---

Generate the comprehensive study breakdown now in clean GitHub-flavored Markdown.`;

        let markdown = '';
        const errors = [];
        let isQuota = false;
        let isUnavailable = false;

        for (const model of GEMINI_MODELS) {
          try {
            const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
            const gResp = await fetch(url, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              signal: AbortSignal.timeout(8000),
              body: JSON.stringify({
                contents: [{ parts: [{ text: systemPrompt + '\n\n' + promptText }] }],
                generationConfig: {
                  temperature: prompt_type === 'questions' ? 0.4 : 0.2
                }
              })
            });

            if (gResp.ok) {
              const d = await gResp.json();
              markdown = d?.candidates?.[0]?.content?.parts?.[0]?.text || '';
              if (markdown) break;
            } else {
              const errText = await gResp.text();
              if (gResp.status === 429) isQuota = true;
              if (gResp.status === 503) isUnavailable = true;
              errors.push(`${model} HTTP ${gResp.status}: ${errText}`);
            }
          } catch (e) {
            if (e.name === 'TimeoutError') isUnavailable = true;
            errors.push(`${model} exception: ${e.message}`);
          }
        }

        if (!markdown) {
          const statusCode = isQuota ? 429 : (isUnavailable ? 503 : 500);
          const errorMsg = isQuota
            ? 'AI Tutor daily quota reached. Please try again later or unlock with a Study Pass.'
            : (isUnavailable
                ? 'AI Tutor service is temporarily experiencing high traffic spikes. Please tap Retry in a moment.'
                : `Gemini API failure: ${errors.join(' | ')}`);
          res.writeHead(statusCode, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
          return res.end(JSON.stringify({ error: errorMsg, code: isQuota ? 'QUOTA_EXCEEDED' : (isUnavailable ? 'HIGH_DEMAND' : 'API_ERROR') }));
        }

        const now = Date.now();
        const hash = cache_key || crypto.createHash('sha256').update(`${course_code}:p${page_number || unit_number}:${prompt_type}`).digest('hex');

        try {
          db.prepare(`
            INSERT INTO ai_cache (cache_key, course_code, unit_number, page_number, prompt_type, content_markdown, cached_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(cache_key) DO UPDATE SET content_markdown = excluded.content_markdown, cached_at = excluded.cached_at, updated_at = CURRENT_TIMESTAMP
          `).run(hash, course_code, unit_number, page_number || 1, prompt_type, markdown, now);
        } catch (_) {}

        res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ success: true, content_markdown: markdown, cached_at: now }));
      } catch (err) {
        const statusCode = err.status || 500;
        res.writeHead(statusCode, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ error: err.message, code: err.code || 'UNKNOWN' }));
      }
    });
    return;
  }

  // Handle local proxy for /api/download so progress bar and downloads work on localhost
  if (reqUrl.pathname === '/api/download') {
    const raw = reqUrl.searchParams.get('url');
    let customFilename = reqUrl.searchParams.get('filename');

    if (!raw) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ error: 'Missing url parameter' }));
    }

    try {
      const upstream = new URL(raw);
      const host = upstream.hostname.toLowerCase();
      const isAllowedHost = host === 'd198y4z1gpgoxg.cloudfront.net' ||
        host === 'sgou.ac.in' ||
        host.endsWith('.sgou.ac.in') ||
        host.endsWith('.workers.dev');

      if (upstream.protocol !== 'https:' || !isAllowedHost) {
        res.writeHead(403, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ error: 'Host or protocol forbidden' }));
      }

      let filename = (customFilename || '')
        .replace(/[\r\n\x00-\x1f\x7f/\\]/g, '')
        .replace(/\.\.+/g, '')
        .trim();

      if (!filename) {
        const segs = upstream.pathname.split('/').filter(Boolean);
        filename = (segs[segs.length - 1] || 'course_slm.pdf')
          .replace(/[\r\n\x00-\x1f\x7f/\\]/g, '')
          .trim();
      }
      if (!filename.toLowerCase().endsWith('.pdf')) filename += '.pdf';

      const getOptions = {
        method: req.method === 'HEAD' ? 'HEAD' : 'GET',
        headers: { 'User-Agent': 'SGOU-DevServer/2.0' }
      };
      if (req.headers.range) {
        getOptions.headers['Range'] = req.headers.range;
      }

      let targetUpstream = upstream;
      if (host.endsWith('.workers.dev') && upstream.searchParams.has('url')) {
        try {
          const innerUrl = new URL(upstream.searchParams.get('url'));
          if (innerUrl.protocol === 'https:' && (innerUrl.hostname === 'd198y4z1gpgoxg.cloudfront.net' || innerUrl.hostname.endsWith('sgou.ac.in'))) {
            targetUpstream = innerUrl;
          }
        } catch (_) {}
      }

      const upstreamReq = https.request(targetUpstream, getOptions, upstreamRes => {
        if (upstreamRes.statusCode >= 300 && upstreamRes.statusCode < 400 && upstreamRes.headers.location) {
          if (!res.headersSent) {
            res.writeHead(302, { Location: upstreamRes.headers.location });
            res.end();
          }
          return;
        }

        const isInline = reqUrl.searchParams.get('inline') === '1';
        const disposition = isInline ? 'inline' : 'attachment';

        const headers = {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `${disposition}; filename="${encodeURIComponent(filename)}"`,
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Expose-Headers': 'Content-Length, Content-Disposition, Content-Range, Accept-Ranges',
          'Cache-Control': req.headers.range ? 'no-transform, public, max-age=3600' : 'public, max-age=86400',
          'X-Content-Type-Options': 'nosniff'
        };

        const cl = upstreamRes.headers['content-length'];
        if (cl) headers['Content-Length'] = cl;
        const cr = upstreamRes.headers['content-range'];
        if (cr) headers['Content-Range'] = cr;
        headers['Accept-Ranges'] = upstreamRes.headers['accept-ranges'] || 'bytes';

        res.writeHead(upstreamRes.statusCode || 200, headers);
        if (req.method === 'HEAD') {
          upstreamRes.resume();
          return res.end();
        }
        upstreamRes.pipe(res);

        upstreamRes.on('error', (err) => {
          if (!res.destroyed) res.destroy(err);
        });
      });

      upstreamReq.on('error', err => {
        if (!res.headersSent) {
          res.writeHead(502, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Upstream fetch failed', message: err.message }));
        } else if (!res.destroyed) {
          res.destroy();
        }
      });

      res.on('close', () => {
        if (!res.writableEnded) {
          upstreamReq.destroy();
        }
      });
      return;
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ error: 'Invalid URL' }));
    }
  }

  // Security: prevent directory traversal (reject any raw traversal tokens before resolution)
  const rawUrl = req.url || '';
  if (rawUrl.includes('..') || rawUrl.includes('%2e%2e') || rawUrl.includes('%2E%2E')) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    return res.end('Forbidden');
  }
  try {
    if (decodeURIComponent(rawUrl).includes('..')) {
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      return res.end('Forbidden');
    }
  } catch (_) {
    res.writeHead(400, { 'Content-Type': 'text/plain' });
    return res.end('Bad Request');
  }

  // Security: block dotfiles and hidden dot-directories (.git, .env, .gitignore, etc.)
  const pathSegments = reqUrl.pathname.split('/');
  if (pathSegments.some(seg => seg.startsWith('.'))) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    return res.end('Forbidden');
  }

  // Handle static files
  const safeRoot = path.resolve(__dirname) + path.sep;
  let filePath = path.resolve(__dirname, reqUrl.pathname === '/' ? 'index.html' : '.' + reqUrl.pathname);

  // Security: prevent directory traversal by anchoring to root with directory separator
  if (!filePath.startsWith(safeRoot)) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    return res.end('Forbidden');
  }

  // Rewrite /dashboard or /admin to admin/dashboard.html
  if (reqUrl.pathname === '/dashboard' || reqUrl.pathname === '/admin' || reqUrl.pathname === '/admin/dashboard') {
    filePath = path.join(__dirname, 'admin', 'dashboard.html');
  } else if (
    reqUrl.pathname === '/view' || reqUrl.pathname.startsWith('/view/') ||
    reqUrl.pathname === '/course' || reqUrl.pathname.startsWith('/course/') ||
    reqUrl.pathname === '/programme' || reqUrl.pathname.startsWith('/programme/') ||
    reqUrl.pathname === '/view.html' || reqUrl.pathname === '/reader.html' ||
    reqUrl.pathname === '/reader' || reqUrl.pathname.startsWith('/reader/') ||
    reqUrl.pathname === '/programme' || reqUrl.pathname.startsWith('/programme/') ||
    reqUrl.pathname === '/browse' || reqUrl.pathname === '/search' || reqUrl.pathname.startsWith('/search/') ||
    reqUrl.pathname === '/library' || reqUrl.pathname === '/me' || reqUrl.pathname.startsWith('/me/') ||
    reqUrl.pathname === '/setup'
  ) {
    filePath = path.join(__dirname, 'index.html');
  }

  // Support clean URLs (e.g. /reader -> reader.html, /view -> view.html)
  if (!fs.existsSync(filePath) && fs.existsSync(filePath + '.html')) {
    filePath = filePath + '.html';
  }

  // Fallback checks for moved assets in subdirectories (data/, assets/icons/, assets/images/)
  if (!fs.existsSync(filePath)) {
    const base = path.basename(reqUrl.pathname);
    if (fs.existsSync(path.join(__dirname, 'data', base))) {
      filePath = path.join(__dirname, 'data', base);
    } else if (fs.existsSync(path.join(__dirname, 'assets', 'icons', base))) {
      filePath = path.join(__dirname, 'assets', 'icons', base);
    } else if (fs.existsSync(path.join(__dirname, 'assets', 'images', base))) {
      filePath = path.join(__dirname, 'assets', 'images', base);
    }
  }

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('Not Found');
    }

    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0'
    });
    fs.createReadStream(filePath).pipe(res);
  });
});

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`\n========================================`);
    console.log(`  SGOU SLM Browser Local Server`);
    console.log(`  Running at: http://localhost:${PORT}`);
    console.log(`  Edge download proxy active on /api/download`);
    console.log(`========================================\n`);
  });
}

module.exports = server;
