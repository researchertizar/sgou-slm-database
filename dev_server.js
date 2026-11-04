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
const DB_PATH = path.join(__dirname, 'data', 'telemetry.db');
const db = new DatabaseSync(DB_PATH);

// Initialize schema from cloudflare-worker/schema.sql
const schemaPath = path.join(__dirname, 'cloudflare-worker', 'schema.sql');
if (fs.existsSync(schemaPath)) {
  db.exec(fs.readFileSync(schemaPath, 'utf8'));
}

// Rate limiting map for authentication (ip -> { attempts, lockedUntil })
const authRateLimits = new Map();

function isRateLimited(ip) {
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

function verifyAdminToken(token) {
  const configuredSecret = process.env.SGOU_ADMIN_SECRET || 'sgou_admin_production_secure_token_2026';
  const expectedHash = crypto.createHash('sha256').update(configuredSecret).digest();
  const providedHash = crypto.createHash('sha256').update(String(token || '')).digest();
  return crypto.timingSafeEqual(expectedHash, providedHash);
}

const server = http.createServer((req, res) => {
  const reqUrl = new URL(req.url, `http://${req.headers.host || 'localhost:' + PORT}`);
  const clientIp = req.socket.remoteAddress || '127.0.0.1';

  // 1. Real Ingestion Route: /api/telemetry (POST)
  if (reqUrl.pathname === '/api/telemetry' && req.method === 'POST') {
    // DoS Protection: max 64KB payload
    const contentLength = parseInt(req.headers['content-length'] || '0', 10);
    if (contentLength > 65536) {
      res.writeHead(413, { 'Content-Type': 'application/json' });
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
        const { sid, profile = {}, events = [] } = payload;
        if (!sid) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Missing session ID' }));
        }

        // Upsert real session into SQLite
        db.prepare(`
          INSERT INTO telemetry_sessions (
            session_id, country, region, city, isp, device_type, screen_res,
            viewport, dpr, ram_gb, cpu_cores, touch, is_pwa, network_type,
            downlink_mbps, rtt_ms, save_data, theme, last_active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
          ON CONFLICT(session_id) DO UPDATE SET
            last_active = CURRENT_TIMESTAMP,
            network_type = excluded.network_type,
            downlink_mbps = excluded.downlink_mbps,
            rtt_ms = excluded.rtt_ms,
            theme = excluded.theme
        `).run(
          sid,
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

        // Insert real events into SQLite
        const insertEvt = db.prepare(`
          INSERT INTO telemetry_events (session_id, event_type, page_url, time_offset_ms, selector, text_snippet, details_json)
          VALUES (?, ?, ?, ?, ?, ?, ?)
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
            insertReading.run(sid, d.course_code, d.page || 1, d.duration_ms ? (d.duration_ms / 1000) : 0);
          }
        }

        res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        res.end(JSON.stringify({ ok: true, stored: events.length }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        res.end(JSON.stringify({ error: err.message }));
      }
    });
    return;
  }

  // 2. Real Query Route: /api/analytics/query (GET or POST)
  if (reqUrl.pathname === '/api/analytics/query') {
    // Brute-force rate limiting check
    if (isRateLimited(clientIp)) {
      res.writeHead(429, {
        'Content-Type': 'application/json',
        'Retry-After': '900',
        'Access-Control-Allow-Origin': '*'
      });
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
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });

    try {
      if (action === 'overview') {
        const stats = db.prepare(`
          SELECT 
            (SELECT COUNT(DISTINCT session_id) FROM telemetry_sessions) as total_sessions,
            (SELECT COUNT(DISTINCT session_id) FROM telemetry_sessions WHERE start_time >= date('now', 'start of day')) as today_sessions,
            (SELECT COUNT(*) FROM zero_search_ledger) as zero_searches_count,
            (SELECT COALESCE(SUM(rage_count), 0) FROM rage_click_ledger) as rage_clicks_count,
            (SELECT COALESCE(ROUND(AVG(dwell_seconds)), 0) FROM reading_dwell_ledger) as avg_dwell_seconds
        `).get();
        return res.end(JSON.stringify({ overview: stats }));
      }

      if (action === 'funnel') {
        const landing = db.prepare(`SELECT COUNT(DISTINCT session_id) as total FROM telemetry_sessions`).get().total || 0;
        const searched = db.prepare(`SELECT COUNT(DISTINCT session_id) as total FROM telemetry_events WHERE event_type IN ('search', 'search_focused', 'search_hesitation')`).get().total || 0;
        const inspected = db.prepare(`SELECT COUNT(DISTINCT session_id) as total FROM telemetry_events WHERE event_type = 'click' AND (selector LIKE '%card%' OR selector LIKE '%item%' OR details_json LIKE '%card%')`).get().total || 0;
        const completed = db.prepare(`SELECT COUNT(DISTINCT session_id) as total FROM telemetry_events WHERE event_type IN ('document_download', 'reader_page_dwell', 'consumption_choice')`).get().total || 0;

        return res.end(JSON.stringify({
          funnel: {
            landing,
            searched,
            inspected,
            completed,
            pct_searched: landing ? Math.round((searched / landing) * 100) : 0,
            pct_inspected: landing ? Math.round((inspected / landing) * 100) : 0,
            pct_completed: landing ? Math.round((completed / landing) * 100) : 0
          }
        }));
      }

      if (action === 'geo') {
        const results = db.prepare(`
          SELECT region, city, COUNT(*) as count
          FROM telemetry_sessions
          GROUP BY region, city
          ORDER BY count DESC
          LIMIT 15
        `).all();
        return res.end(JSON.stringify({ geo: results }));
      }

      if (action === 'zero_searches') {
        const results = db.prepare(`
          SELECT query, category, hit_count, last_searched
          FROM zero_search_ledger
          ORDER BY hit_count DESC
          LIMIT 30
        `).all();
        return res.end(JSON.stringify({ zero_searches: results }));
      }

      if (action === 'frictions') {
        const results = db.prepare(`
          SELECT element_selector, text_sample, rage_count, last_rage
          FROM rage_click_ledger
          ORDER BY rage_count DESC
          LIMIT 25
        `).all();
        return res.end(JSON.stringify({ rage_clicks: results }));
      }

      if (action === 'devices') {
        const devices = db.prepare(`
          SELECT device_type, COUNT(*) as count
          FROM telemetry_sessions
          GROUP BY device_type
        `).all();
        const networks = db.prepare(`
          SELECT network_type, COUNT(*) as count
          FROM telemetry_sessions
          GROUP BY network_type
        `).all();
        return res.end(JSON.stringify({ devices, networks }));
      }

      if (action === 'recent_events') {
        const results = db.prepare(`
          SELECT id, session_id, event_type, page_url, selector, text_snippet, details_json, created_at
          FROM telemetry_events
          ORDER BY id DESC
          LIMIT 50
        `).all();
        return res.end(JSON.stringify({ recent_events: results }));
      }

      return res.end(JSON.stringify({ error: 'Unknown action' }));
    } catch (err) {
      return res.end(JSON.stringify({ error: err.message }));
    }
  }

  // Handle local proxy for /api/download so progress bar and downloads work on localhost
  if (reqUrl.pathname === '/api/download') {
    const raw = reqUrl.searchParams.get('url');
    let customFilename = reqUrl.searchParams.get('filename');

    if (!raw) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Missing url parameter' }));
    }

    try {
      const upstream = new URL(raw);
      const ALLOWED_HOSTS = new Set(['d198y4z1gpgoxg.cloudfront.net', 'sgou.ac.in', 'www.sgou.ac.in']);

      if (upstream.protocol !== 'https:' || !ALLOWED_HOSTS.has(upstream.hostname.toLowerCase())) {
        res.writeHead(403, { 'Content-Type': 'application/json' });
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
        headers: { 'User-Agent': 'SGOU-DevServer/2.0' }
      };
      if (req.headers.range) {
        getOptions.headers['Range'] = req.headers.range;
      }

      const upstreamReq = https.get(upstream, getOptions, upstreamRes => {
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
          'Cache-Control': 'public, max-age=86400',
          'X-Content-Type-Options': 'nosniff'
        };

        const cl = upstreamRes.headers['content-length'];
        if (cl) headers['Content-Length'] = cl;
        const cr = upstreamRes.headers['content-range'];
        if (cr) headers['Content-Range'] = cr;
        const ar = upstreamRes.headers['accept-ranges'];
        if (ar) headers['Accept-Ranges'] = ar;

        res.writeHead(upstreamRes.statusCode || 200, headers);
        upstreamRes.pipe(res);
      });

      upstreamReq.on('error', err => {
        if (!res.headersSent) {
          res.writeHead(502, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Upstream fetch failed', message: err.message }));
        } else {
          res.destroy();
        }
      });

      req.on('close', () => {
        upstreamReq.destroy();
      });
      return;
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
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

  // Rewrite /view/:course or clean /view to view.html
  if (reqUrl.pathname === '/view' || reqUrl.pathname.startsWith('/view/')) {
    filePath = path.join(__dirname, 'view.html');
  }

  // Rewrite /dashboard or /admin to admin/dashboard.html
  if (reqUrl.pathname === '/dashboard' || reqUrl.pathname === '/admin' || reqUrl.pathname === '/admin/dashboard') {
    filePath = path.join(__dirname, 'admin', 'dashboard.html');
  }

  // Rewrite /reader to reader.html
  if (reqUrl.pathname === '/reader' || reqUrl.pathname.startsWith('/reader/')) {
    filePath = path.join(__dirname, 'reader.html');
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
