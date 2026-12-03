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
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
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
        const payload = await request.json();
        const { sid, uid = null, is_returning = 0, visit_count = 1, is_active = 0, profile = {}, events = [] } = payload;
        if (!sid) {
          return new Response(JSON.stringify({ error: 'Missing session ID' }), { status: 400, headers: corsHeaders });
        }

        const cf = request.cf || {};

        // If Cloudflare D1 is bound, execute batch writes
        if (env && env.DB) {
          const sessionStmt = env.DB.prepare(`
            INSERT INTO telemetry_sessions (
              session_id, user_id, is_returning, visit_count, is_active,
              country, region, city, postal_code, latitude, longitude,
              isp, colo, device_type, screen_res, viewport, dpr, ram_gb, cpu_cores,
              touch, is_pwa, network_type, downlink_mbps, rtt_ms, save_data, theme, last_active
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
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
          `).bind(
            sid,
            uid,
            is_returning ? 1 : 0,
            visit_count,
            is_active ? 1 : 0,
            cf.country || 'IN',
            cf.region || 'Unknown',
            cf.city || 'Unknown',
            cf.postalCode || null,
            cf.latitude || null,
            cf.longitude || null,
            cf.asOrganization || 'Unknown',
            cf.colo || 'Unknown',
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

          const dbBatch = [sessionStmt];

          // Upsert into persistent user ledger on boot, milestones, reads, and downloads
          const hasDownloads = events.filter(e => e.t === 'document_download' || e.t === 'reader_download').length;
          const hasReads = events.filter(e => e.t === 'reader_open').length;
          const shouldSyncUser = payload.sync_user === 1 || events.some(e => e.t === 'app_boot' || e.t === 'document_download' || e.t === 'reader_open' || e.t === 'reader_page_dwell');
          if (uid && shouldSyncUser) {
            dbBatch.push(env.DB.prepare(`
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
            `).bind(
              uid,
              visit_count,
              hasDownloads,
              hasReads,
              cf.country || 'IN',
              cf.region || 'Unknown',
              cf.city || 'Unknown',
              profile.touch ? 'mobile' : 'desktop'
            ));
          }

          const eventStmt = env.DB.prepare(`
            INSERT INTO telemetry_events (session_id, event_type, page_url, time_offset_ms, selector, text_snippet, details_json)
            VALUES (?, ?, ?, ?, ?, ?, ?)
          `);

          for (const evt of events) {
            // Filter non-actionable passive events from SQLite storage (GA4 already captures 100% of these)
            if (evt.t === 'section_in_view') continue;

            const d = evt.d || {};
            dbBatch.push(eventStmt.bind(
              sid,
              evt.t || 'generic',
              evt.url || '/',
              evt.ts || 0,
              d.selector || d.el || d.tag || null,
              d.text || null,
              JSON.stringify(d)
            ));

            // Track Zero-Searches
            if (evt.t === 'zero_search' && d.q) {
              dbBatch.push(env.DB.prepare(`
                INSERT INTO zero_search_ledger (query, category, hit_count, last_searched)
                VALUES (?, ?, 1, CURRENT_TIMESTAMP)
                ON CONFLICT(query) DO UPDATE SET hit_count = hit_count + 1, last_searched = CURRENT_TIMESTAMP
              `).bind(String(d.q).trim().toLowerCase(), d.tab || 'ALL'));
            }

            // Track Rage Clicks
            if (evt.t === 'rage_click' && d.selector) {
              dbBatch.push(env.DB.prepare(`
                INSERT INTO rage_click_ledger (element_selector, text_sample, rage_count, last_rage)
                VALUES (?, ?, 1, CURRENT_TIMESTAMP)
                ON CONFLICT(element_selector) DO UPDATE SET rage_count = rage_count + 1, last_rage = CURRENT_TIMESTAMP
              `).bind(String(d.selector).slice(0, 100), String(d.text || '').slice(0, 50)));
            }

            // Track Reading Dwell
            if (evt.t === 'reader_page_dwell' && d.course_code) {
              const dwellSec = Number(d.dwell_seconds ?? d.dwell_sec ?? (d.duration_ms ? d.duration_ms / 1000 : 0)) || 0;
              if (dwellSec >= 1 && dwellSec <= 1800) {
                dbBatch.push(env.DB.prepare(`
                  INSERT INTO reading_dwell_ledger (session_id, course_code, page_number, dwell_seconds)
                  VALUES (?, ?, ?, ?)
                `).bind(sid, d.course_code, d.page || 1, dwellSec));
              }
            }
          }

          // Safety guard: cap batch size to 30 statements per request to prevent D1 row write exhaustion
          if (dbBatch.length > 30) dbBatch.length = 30;

          if (ctx && ctx.waitUntil) {
            ctx.waitUntil(env.DB.batch(dbBatch));
          } else {
            await env.DB.batch(dbBatch);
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
      const token = (authHeader.replace(/^Bearer\s+/i, '') || urlObj.searchParams.get('token') || '').trim();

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

      function getTimeFilter(param, col = 'start_time') {
        const p = (param || 'all').toLowerCase();
        if (p === 'today' || p === '24h') return `${col} >= date('now', 'start of day')`;
        if (p === '7d') return `${col} >= date('now', '-7 days')`;
        if (p === '30d') return `${col} >= date('now', '-30 days')`;
        return '1=1';
      }

      try {
        if (action === 'funnel') {
          const tf = urlObj.searchParams.get('timeframe') || urlObj.searchParams.get('period') || 'all';
          const sessCond = getTimeFilter(tf, 'start_time');
          const evtCond = getTimeFilter(tf, 'created_at');

          const landing = await env.DB.prepare(`SELECT COUNT(DISTINCT session_id) as total FROM telemetry_sessions WHERE ${sessCond}`).first('total') || 0;
          const searched = await env.DB.prepare(`SELECT COUNT(DISTINCT session_id) as total FROM telemetry_events WHERE ${evtCond} AND (event_type IN ('search', 'search_focused', 'search_hesitation', 'filter_change', 'zero_search') OR selector LIKE '%search%' OR selector LIKE '%sq%')`).first('total') || 0;
          const inspected = await env.DB.prepare(`SELECT COUNT(DISTINCT session_id) as total FROM telemetry_events WHERE ${evtCond} AND (event_type IN ('subject_open', 'view_item') OR ((event_type IN ('click', 'ui_click')) AND (selector LIKE '%subj%' OR selector LIKE '%course%' OR details_json LIKE '%course%')))`).first('total') || 0;
          const completed = await env.DB.prepare(`SELECT COUNT(DISTINCT session_id) as total FROM telemetry_events WHERE ${evtCond} AND event_type IN ('document_download', 'reader_open', 'reader_page_dwell', 'consumption_choice', 'file_download')`).first('total') || 0;

          const pctSearched = landing > 0 ? Math.min(100, Math.round((searched / landing) * 100)) : 0;
          const pctInspected = searched > 0 ? Math.min(100, Math.round((inspected / searched) * 100)) : (landing > 0 ? Math.min(100, Math.round((inspected / landing) * 100)) : 0);
          const pctCompleted = inspected > 0 ? Math.min(100, Math.round((completed / inspected) * 100)) : (landing > 0 ? Math.min(100, Math.round((completed / landing) * 100)) : 0);
          const overallConversion = landing > 0 ? Math.min(100, Math.round((completed / landing) * 100)) : 0;

          return new Response(JSON.stringify({
            funnel: {
              timeframe: tf,
              landing,
              searched,
              inspected,
              completed,
              pct_searched: pctSearched,
              pct_inspected: pctInspected,
              pct_completed: pctCompleted,
              overall_conversion: overallConversion,
              step_1_to_2_drop: landing > 0 ? Math.max(0, 100 - pctSearched) : 0,
              step_2_to_3_drop: searched > 0 ? Math.max(0, 100 - pctInspected) : 0,
              step_3_to_4_drop: inspected > 0 ? Math.max(0, 100 - pctCompleted) : 0
            }
          }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
        }
        if (action === 'overview') {
          const tf = urlObj.searchParams.get('timeframe') || urlObj.searchParams.get('period') || 'all';
          const sessCond = getTimeFilter(tf, 'start_time');
          const evtCond = getTimeFilter(tf, 'created_at');
          const zeroCond = getTimeFilter(tf, 'last_searched');
          const rageCond = getTimeFilter(tf, 'last_rage');

          const sessionsCount = await env.DB.prepare(`SELECT COUNT(DISTINCT session_id) as total FROM telemetry_sessions WHERE ${sessCond}`).first('total');
          const todayCount = await env.DB.prepare("SELECT COUNT(DISTINCT session_id) as today FROM telemetry_sessions WHERE start_time >= date('now', 'start of day')").first('today');
          const liveSessions = await env.DB.prepare("SELECT COUNT(DISTINCT session_id) as total FROM telemetry_sessions WHERE last_active >= datetime('now', '-3 minutes')").first('total');
          const liveUsers = await env.DB.prepare("SELECT COUNT(DISTINCT user_id) as total FROM telemetry_sessions WHERE last_active >= datetime('now', '-3 minutes') AND user_id IS NOT NULL AND user_id != ''").first('total');
          const activeSessions = await env.DB.prepare(`SELECT COUNT(DISTINCT session_id) as total FROM telemetry_sessions WHERE is_active = 1 AND ${sessCond}`).first('total');
          const totalUsers = await env.DB.prepare(`SELECT COUNT(DISTINCT user_id) as total FROM telemetry_sessions WHERE user_id IS NOT NULL AND user_id != '' AND ${sessCond}`).first('total');
          const returningUsers = await env.DB.prepare(`SELECT COUNT(DISTINCT user_id) as total FROM telemetry_sessions WHERE user_id IS NOT NULL AND user_id != '' AND (is_returning = 1 OR visit_count > 1) AND ${sessCond}`).first('total');
          const zeroCount = await env.DB.prepare(`SELECT COUNT(*) as total FROM zero_search_ledger WHERE ${zeroCond}`).first('total');
          const rageCount = await env.DB.prepare(`SELECT COALESCE(SUM(rage_count), 0) as total FROM rage_click_ledger WHERE ${rageCond}`).first('total');
          const avgDwell = await env.DB.prepare(`SELECT AVG(dwell_seconds) as avg FROM reading_dwell_ledger WHERE dwell_seconds BETWEEN 2 AND 1800 AND ${evtCond}`).first('avg');
          const totalDownloads = await env.DB.prepare(`SELECT COUNT(*) as total FROM telemetry_events WHERE event_type IN ('document_download', 'reader_download') AND ${evtCond}`).first('total');
          const totalReads = await env.DB.prepare(`SELECT COUNT(*) as total FROM telemetry_events WHERE event_type = 'reader_open' AND ${evtCond}`).first('total');
          const pwaSessions = await env.DB.prepare(`SELECT COUNT(DISTINCT session_id) as total FROM telemetry_sessions WHERE is_pwa = 1 AND ${sessCond}`).first('total');
          const darkTheme = await env.DB.prepare(`SELECT COUNT(DISTINCT session_id) as total FROM telemetry_sessions WHERE theme = 'dark' AND ${sessCond}`).first('total');
          const lightTheme = await env.DB.prepare(`SELECT COUNT(DISTINCT session_id) as total FROM telemetry_sessions WHERE theme = 'light' AND ${sessCond}`).first('total');
          const totalEvents = await env.DB.prepare(`SELECT COUNT(*) as total FROM telemetry_events WHERE ${evtCond}`).first('total');
          const fbUnread = await env.DB.prepare("SELECT COUNT(*) as total FROM feedback_ledger WHERE status = 'new'").first('total');

          const totalSess = sessionsCount || 0;
          const totalUsr = totalUsers || 0;
          const retUsr = returningUsers || 0;
          const returningRatePct = totalUsr > 0 ? Math.round((retUsr / totalUsr) * 100) : 0;
          const rages = (await env.DB.prepare(`SELECT COUNT(*) as c FROM telemetry_events WHERE event_type = 'rage_click' AND ${evtCond}`).first('c')) || (rageCount || 0);
          const deads = (await env.DB.prepare(`SELECT COUNT(*) as c FROM telemetry_events WHERE event_type = 'dead_click' AND ${evtCond}`).first('c')) || 0;
          const errors = (await env.DB.prepare(`SELECT COUNT(*) as c FROM telemetry_events WHERE event_type IN ('reader_error', 'js_error', 'promise_rejection') AND ${evtCond}`).first('c')) || 0;
          const frictionScore = totalSess > 0
            ? Math.round((((rages * 3) + (deads * 1.5) + (errors * 5)) / totalSess) * 10) / 10
            : 0;

          let frictionStatus = 'LOW';
          if (frictionScore >= 15) frictionStatus = 'ELEVATED';
          else if (frictionScore >= 5) frictionStatus = 'MODERATE';

          return new Response(JSON.stringify({
            overview: {
              total_sessions: totalSess,
              today_sessions: todayCount || 0,
              live_sessions: liveSessions || 0,
              live_users: liveUsers || 0,
              active_sessions: activeSessions || 0,
              total_users: totalUsr,
              returning_users: retUsr,
              returning_rate_pct: returningRatePct,
              zero_searches_count: zeroCount || 0,
              rage_clicks_count: rageCount || 0,
              avg_dwell_seconds: Math.round(avgDwell || 0),
              total_downloads: totalDownloads || 0,
              total_reads: totalReads || 0,
              pwa_sessions: pwaSessions || 0,
              dark_theme_sessions: darkTheme || 0,
              light_theme_sessions: lightTheme || 0,
              total_events: totalEvents || 0,
              feedback_unread: fbUnread || 0,
              server_time_iso: new Date().toISOString(),
              friction_index: {
                score: frictionScore,
                status: frictionStatus,
                rages,
                deads,
                errors
              }
            }
          }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
        }

        if (action === 'friction_index') {
          const tf = urlObj.searchParams.get('timeframe') || urlObj.searchParams.get('period') || 'all';
          const sessCond = getTimeFilter(tf, 'start_time');
          const evtCond = getTimeFilter(tf, 'created_at');

          const totalSessions = await env.DB.prepare(`SELECT COUNT(DISTINCT session_id) as total FROM telemetry_sessions WHERE ${sessCond}`).first('total') || 0;
          const rages = await env.DB.prepare(`SELECT COUNT(*) as total FROM telemetry_events WHERE event_type = 'rage_click' AND ${evtCond}`).first('total') || 0;
          const deads = await env.DB.prepare(`SELECT COUNT(*) as total FROM telemetry_events WHERE event_type = 'dead_click' AND ${evtCond}`).first('total') || 0;
          const jsErrors = await env.DB.prepare(`SELECT COUNT(*) as total FROM telemetry_events WHERE event_type IN ('js_error', 'promise_rejection') AND ${evtCond}`).first('total') || 0;

          const score = totalSessions > 0
            ? Math.round((((rages * 3) + (deads * 1.5) + (jsErrors * 5)) / totalSessions) * 10) / 10
            : 0;

          let status = 'LOW';
          let recommendation = 'UI interaction telemetry is exceptionally smooth. Zero major friction points.';
          if (score >= 15) {
            status = 'ELEVATED';
            recommendation = 'Critical friction detected. Inspect top rage and dead click targets to repair broken interactions.';
          } else if (score >= 5) {
            status = 'MODERATE';
            recommendation = 'Moderate user friction observed. Review dead click text targets and add visual feedback cues.';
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
              score,
              status,
              total_sessions: totalSessions,
              rage_clicks: rages,
              dead_clicks: deads,
              js_errors: jsErrors,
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
          return new Response(JSON.stringify({ users: { summary: userSummary, cohorts: topCohorts } }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
        }

        if (action === 'timeseries') {
          const daily = (await env.DB.prepare("SELECT date(start_time) as date_label, COUNT(DISTINCT session_id) as sessions FROM telemetry_sessions GROUP BY date_label ORDER BY date_label DESC LIMIT 14").all()).results || [];
          const hourlyToday = (await env.DB.prepare("SELECT strftime('%H:00', start_time) as hour_label, COUNT(DISTINCT session_id) as sessions FROM telemetry_sessions WHERE start_time >= date('now', 'start of day') GROUP BY hour_label ORDER BY hour_label ASC").all()).results || [];
          return new Response(JSON.stringify({ timeseries: { daily: daily.reverse(), hourly: hourlyToday } }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
        }

        if (action === 'heatmatrix') {
          const matrix = (await env.DB.prepare("SELECT cast(strftime('%w', start_time) as integer) as day_of_week, case when cast(strftime('%H', start_time) as integer) between 6 and 11 then 'Morning' when cast(strftime('%H', start_time) as integer) between 12 and 16 then 'Afternoon' when cast(strftime('%H', start_time) as integer) between 17 and 21 then 'Evening' else 'Night' end as time_block, COUNT(*) as session_count FROM telemetry_sessions GROUP BY day_of_week, time_block").all()).results || [];
          return new Response(JSON.stringify({ heatmatrix: matrix }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
        }

        if (action === 'comparison') {
          const period = (urlObj.searchParams.get('period') || 'today').toLowerCase();
          let curFilter = "start_time >= date('now', 'start of day')";
          let prevFilter = "start_time >= date('now', '-1 day', 'start of day') AND start_time < date('now', 'start of day')";
          let curEventFilter = "created_at >= date('now', 'start of day')";
          let prevEventFilter = "created_at >= date('now', '-1 day', 'start of day') AND created_at < date('now', 'start of day')";

          if (period === '24h') {
            curFilter = "start_time >= datetime('now', '-24 hours')";
            prevFilter = "start_time >= datetime('now', '-48 hours') AND start_time < datetime('now', '-24 hours')";
            curEventFilter = "created_at >= datetime('now', '-24 hours')";
            prevEventFilter = "created_at >= datetime('now', '-48 hours') AND created_at < datetime('now', '-24 hours')";
          } else if (period === '7d') {
            curFilter = "start_time >= date('now', '-7 days')";
            prevFilter = "start_time >= date('now', '-14 days') AND start_time < date('now', '-7 days')";
            curEventFilter = "created_at >= date('now', '-7 days')";
            prevEventFilter = "created_at >= date('now', '-14 days') AND created_at < date('now', '-7 days')";
          } else if (period === '30d' || period === 'all') {
            curFilter = "start_time >= date('now', '-30 days')";
            prevFilter = "start_time >= date('now', '-60 days') AND start_time < date('now', '-30 days')";
            curEventFilter = "created_at >= date('now', '-30 days')";
            prevEventFilter = "created_at >= date('now', '-60 days') AND created_at < date('now', '-30 days')";
          }

          const curSessions = await env.DB.prepare(`SELECT COUNT(DISTINCT session_id) as total FROM telemetry_sessions WHERE ${curFilter}`).first('total') || 0;
          const prevSessions = await env.DB.prepare(`SELECT COUNT(DISTINCT session_id) as total FROM telemetry_sessions WHERE ${prevFilter}`).first('total') || 0;

          const curSearches = await env.DB.prepare(`SELECT COUNT(*) as total FROM telemetry_events WHERE event_type IN ('search', 'zero_search') AND ${curEventFilter}`).first('total') || 0;
          const prevSearches = await env.DB.prepare(`SELECT COUNT(*) as total FROM telemetry_events WHERE event_type IN ('search', 'zero_search') AND ${prevEventFilter}`).first('total') || 0;

          const curRages = await env.DB.prepare(`SELECT COUNT(*) as total FROM telemetry_events WHERE event_type = 'rage_click' AND ${curEventFilter}`).first('total') || 0;
          const prevRages = await env.DB.prepare(`SELECT COUNT(*) as total FROM telemetry_events WHERE event_type = 'rage_click' AND ${prevEventFilter}`).first('total') || 0;

          const curDownloads = await env.DB.prepare(`SELECT COUNT(*) as total FROM telemetry_events WHERE event_type = 'document_download' AND ${curEventFilter}`).first('total') || 0;
          const prevDownloads = await env.DB.prepare(`SELECT COUNT(*) as total FROM telemetry_events WHERE event_type = 'document_download' AND ${prevEventFilter}`).first('total') || 0;

          const calcDelta = (cur, prev) => {
            if (!prev) return cur > 0 ? 100 : 0;
            return Math.round(((cur - prev) / prev) * 100);
          };

          return new Response(JSON.stringify({
            period,
            metrics: {
              sessions: { current: curSessions, previous: prevSessions, delta_pct: calcDelta(curSessions, prevSessions) },
              searches: { current: curSearches, previous: prevSearches, delta_pct: calcDelta(curSearches, prevSearches) },
              rage_clicks: { current: curRages, previous: prevRages, delta_pct: calcDelta(curRages, prevRages) },
              downloads: { current: curDownloads, previous: prevDownloads, delta_pct: calcDelta(curDownloads, prevDownloads) }
            }
          }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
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
          const format = urlObj.searchParams.get('format') || 'json';
          const sessions = (await env.DB.prepare('SELECT * FROM telemetry_sessions ORDER BY start_time DESC LIMIT 1000').all()).results || [];
          const events = (await env.DB.prepare('SELECT id, session_id, event_type, page_url, selector, text_snippet, details_json, created_at FROM telemetry_events ORDER BY id DESC LIMIT 500').all()).results || [];
          const zeroSearches = (await env.DB.prepare('SELECT query, category, hit_count, last_searched FROM zero_search_ledger ORDER BY hit_count DESC').all()).results || [];
          const frictions = (await env.DB.prepare('SELECT element_selector, text_sample, rage_count, last_rage FROM rage_click_ledger ORDER BY rage_count DESC').all()).results || [];

          if (format === 'json') {
            return new Response(JSON.stringify({
              export_timestamp: new Date().toISOString(),
              platform: 'SGOU Academic Database Telemetry (Cloudflare D1)',
              sessions_count: sessions.length,
              events_count: events.length,
              zero_searches_count: zeroSearches.length,
              frictions_count: frictions.length,
              data: { sessions, events, zero_searches: zeroSearches, frictions }
            }, null, 2), {
              status: 200,
              headers: {
                ...corsHeaders,
                'Content-Type': 'application/json; charset=utf-8',
                'Content-Disposition': 'attachment; filename="sgou_telemetry_export_' + Date.now() + '.json"'
              }
            });
          }

          if (format === 'csv') {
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

            return new Response(csv, {
              status: 200,
              headers: {
                ...corsHeaders,
                'Content-Type': 'text/csv; charset=utf-8',
                'Content-Disposition': 'attachment; filename="sgou_telemetry_export_' + Date.now() + '.csv"'
              }
            });
          }

          if (format === 'ai_prompt') {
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

            return new Response(md, {
              status: 200,
              headers: {
                ...corsHeaders,
                'Content-Type': 'text/markdown; charset=utf-8',
                'Content-Disposition': 'attachment; filename="sgou_telemetry_ai_brief_' + Date.now() + '.md"'
              }
            });
          }

          return new Response(JSON.stringify({ error: 'Unsupported format' }), { status: 400, headers: corsHeaders });
        }

        if (action === 'recent_events') {
          const tf = urlObj.searchParams.get('timeframe') || urlObj.searchParams.get('period') || 'all';
          const evtCond = getTimeFilter(tf, 'created_at');
          const { results } = await env.DB.prepare(`
            SELECT id, session_id, event_type, page_url, selector, text_snippet, details_json,
                   COALESCE(strftime('%Y-%m-%dT%H:%M:%SZ', created_at), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')) AS created_at
            FROM telemetry_events
            WHERE ${evtCond}
            ORDER BY id DESC
            LIMIT 100
          `).all();
          return new Response(JSON.stringify({ recent_events: results }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
        }

        if (action === 'programme_leaderboard') {
          const tf = urlObj.searchParams.get('timeframe') || urlObj.searchParams.get('period') || 'all';
          const evtCond = getTimeFilter(tf, 'created_at');
          const { results } = await env.DB.prepare(`
            SELECT 
              COALESCE(NULLIF(json_extract(details_json, '$.prog'), ''), NULLIF(json_extract(details_json, '$.code'), ''), 'General Academic') as programme,
              COUNT(DISTINCT session_id) as session_count,
              COUNT(CASE WHEN event_type IN ('document_download', 'reader_download') THEN 1 END) as download_count,
              COUNT(CASE WHEN event_type IN ('search', 'search_focused') THEN 1 END) as search_count,
              ROUND(AVG(CASE WHEN event_type = 'reader_page_dwell' THEN cast(COALESCE(json_extract(details_json, '$.dwell_seconds'), json_extract(details_json, '$.dwell_sec')) as real) END), 1) as avg_dwell_sec
            FROM telemetry_events
            WHERE ${evtCond} AND (json_extract(details_json, '$.prog') IS NOT NULL OR json_extract(details_json, '$.code') IS NOT NULL)
            GROUP BY programme
            ORDER BY session_count DESC
            LIMIT 15
          `).all();

          return new Response(JSON.stringify({ leaderboard: results || [] }), {
            status: 200,
            headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60' }
          });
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
            SELECT event_type, details_json, created_at
            FROM telemetry_events
            WHERE event_type LIKE 'support_%'
            ORDER BY id DESC
            LIMIT 1000
          `).all();

          let impressions = 0;
          let contextCounts = { download: 0, reader: 0, home: 0, manual: 0 };
          let chipCounts = { '15': 0, '25': 0, '50': 0, '100': 0, 'custom': 0 };
          let channelCounts = { upi_tap: 0, qr_download: 0, vpa_copy: 0, qr_view: 0 };
          let dismissalCounts = { close_btn: 0, done_btn: 0, backdrop: 0, escape_key: 0 };
          let grossIntentInr = 0;
          let dwellBeforePay = [];
          let dwellBounced = [];

          (modalEvents || []).forEach(evt => {
            let d = {};
            try { d = JSON.parse(evt.details_json || '{}'); } catch (_) {}
            const t = evt.event_type;

            if (t === 'support_modal_open') {
              impressions++;
              const ctx = d.context || 'home';
              contextCounts[ctx] = (contextCounts[ctx] || 0) + 1;
            } else if (t === 'support_amount_select') {
              const amtStr = String(d.amount || '25');
              chipCounts[amtStr] = (chipCounts[amtStr] || 0) + 1;
            } else if (t === 'support_upi_click') {
              channelCounts.upi_tap++;
              const amt = Number(d.amount) || 25;
              grossIntentInr += amt;
              if (d.dwell_ms) dwellBeforePay.push(d.dwell_ms / 1000);
            } else if (t === 'support_qr_download') {
              channelCounts.qr_download++;
              const amt = Number(d.amount) || 25;
              grossIntentInr += amt;
            } else if (t === 'support_copy_upi') {
              channelCounts.vpa_copy++;
              const amt = Number(d.amount) || 25;
              grossIntentInr += amt;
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

          const totalIntents = channelCounts.upi_tap + channelCounts.qr_download + channelCounts.vpa_copy;
          const conversionRate = impressions > 0 ? Math.round((totalIntents / impressions) * 1000) / 10 : 0;
          const avgDwellPay = dwellBeforePay.length > 0 ? Math.round(dwellBeforePay.reduce((a, b) => a + b, 0) / dwellBeforePay.length) : 0;
          const avgDwellBounce = dwellBounced.length > 0 ? Math.round(dwellBounced.reduce((a, b) => a + b, 0) / dwellBounced.length) : 0;

          return new Response(JSON.stringify({
            monetization: {
              impressions,
              total_intents: totalIntents,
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
          const { results: clickEvents } = await env.DB.prepare(`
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

          (clickEvents || []).forEach(evt => {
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

          const { results: zeroSearches } = await env.DB.prepare(`
            SELECT query, category, hit_count, last_searched
            FROM zero_search_ledger
            ORDER BY hit_count DESC
            LIMIT 10
          `).all();

          return new Response(JSON.stringify({
            ui_attention: {
              top_clicked_elements: topElements,
              zone_distribution: zoneMap,
              dead_clicks: deadClicks.slice(0, 12),
              ignored_elements: lowElements,
              unmet_demand_gaps: zeroSearches || []
            }
          }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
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
          const { results: loadEvts } = await env.DB.prepare(`
            SELECT details_json, created_at
            FROM telemetry_events
            WHERE event_type = 'reader_load'
            ORDER BY id DESC
            LIMIT 300
          `).all();
          const { results: errEvts } = await env.DB.prepare(`
            SELECT id, event_type, page_url, details_json, created_at
            FROM telemetry_events
            WHERE event_type IN ('reader_error', 'js_error', 'promise_rejection')
            ORDER BY id DESC
            LIMIT 50
          `).all();
          const { results: vitalEvts } = await env.DB.prepare(`
            SELECT details_json
            FROM telemetry_events
            WHERE event_type = 'web_vital'
            ORDER BY id DESC
            LIMIT 300
          `).all();

          const latencies = [];
          const sources = { offline: 0, proxy: 0, direct: 0 };
          (loadEvts || []).forEach(r => {
            try {
              const d = JSON.parse(r.details_json || '{}');
              if (typeof d.first_page_ms === 'number' && d.first_page_ms > 0) latencies.push(d.first_page_ms);
              if (d.source && sources[d.source] !== undefined) sources[d.source]++;
            } catch (_) {}
          });
          latencies.sort((a, b) => a - b);
          const p50 = latencies.length ? latencies[Math.floor(latencies.length * 0.5)] : 0;
          const p95 = latencies.length ? latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95))] : 0;

          const zoomCount = await env.DB.prepare("SELECT COUNT(*) as c FROM telemetry_events WHERE event_type = 'reader_zoom'").first('c') || 0;
          const pdfSearchCount = await env.DB.prepare("SELECT COUNT(*) as c FROM telemetry_events WHERE event_type = 'reader_pdf_search'").first('c') || 0;

          const vitals = { LCP: [], FCP: [], CLS: [] };
          (vitalEvts || []).forEach(v => {
            try {
              const d = JSON.parse(v.details_json || '{}');
              if (d.metric && Array.isArray(vitals[d.metric]) && typeof d.value === 'number') vitals[d.metric].push(d.value);
            } catch (_) {}
          });
          const avgOf = arr => arr.length ? Math.round((arr.reduce((s, x) => s + x, 0) / arr.length) * 100) / 100 : 0;

          return new Response(JSON.stringify({
            reader_perf: {
              loads: (loadEvts || []).length,
              first_page_p50_ms: p50,
              first_page_p95_ms: p95,
              sources,
              zoom_events: zoomCount,
              pdf_searches: pdfSearchCount,
              vitals: { lcp_ms: avgOf(vitals.LCP), fcp_ms: avgOf(vitals.FCP), cls: avgOf(vitals.CLS) },
              errors: (errEvts || []).map(e => ({ ...e, details: (() => { try { return JSON.parse(e.details_json || '{}'); } catch (_) { return {}; } })() }))
            }
          }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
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

        if (action === 'reset_telemetry' && request.method === 'POST') {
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

        // If no active pass, enforce IP rate limiting (Max 5 generations per minute as guard)
        if (!isPassActive && isClientRateLimited(aiTutorRateLimitMap, clientIp, 10)) {
          return new Response(JSON.stringify({ error: 'Rate limit exceeded: Please wait a moment.' }), {
            status: 429,
            headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Retry-After': '60' }
          });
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
    if (request.method !== 'GET') {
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

      const upstream = await fetch(raw, {
        signal: controller.signal,
        headers: fetchHeaders,
        cf: {
          cacheTtl: 604800,
          cacheEverything: true
        }
      });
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
      headers.set('Cache-Control', 'public, max-age=86400, s-maxage=604800');
      headers.set('X-Content-Type-Options', 'nosniff');
      headers.set('Content-Security-Policy', "default-src 'none'");

      const cl = upstream.headers.get('content-length');
      if (cl) headers.set('Content-Length', cl);
      const cr = upstream.headers.get('content-range');
      if (cr) headers.set('Content-Range', cr);
      const ar = upstream.headers.get('accept-ranges');
      if (ar) headers.set('Accept-Ranges', ar);

      return new Response(upstream.body, {
        status: upstream.status,
        headers
      });

    } catch (err) {
      return Response.redirect(parsed.href, 302);
    }
  }
};
