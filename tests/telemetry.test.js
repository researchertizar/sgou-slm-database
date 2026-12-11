// Exercises Worker telemetry validation, privacy filtering, and authenticated query behavior locally.
process.env.SGOU_ADMIN_SECRET = 'test_telemetry_secret_suite_2026';
// ============================================================================
// SGOU Telemetry & Dashboard Automated Test Suite
// Verifies client sensor integrity, worker endpoints, and dashboard markup
// ============================================================================

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

process.env.SGOU_TELEMETRY_DB = path.join(os.tmpdir(), `sgou_test_telemetry_${process.pid}_${Date.now()}.db`);

const REPO_ROOT = path.resolve(__dirname, '..');

test('Client Sensor: src/telemetry/analytics.ts integrity & capabilities', () => {
  const sensorPath = path.join(REPO_ROOT, 'src', 'telemetry', 'analytics.ts');
  assert.ok(fs.existsSync(sensorPath), 'src/telemetry/analytics.ts must exist on disk');

  const content = fs.readFileSync(sensorPath, 'utf8');
  assert.ok(content.includes('trackEvent'), 'Must expose trackEvent API');
  assert.ok(content.includes('recordZeroSearch'), 'Must expose recordZeroSearch API');
  assert.ok(content.includes('sendBeacon'), 'Must use navigator.sendBeacon for zero-bloat delivery');
  assert.ok(!content.includes('getOrCreateUid'), 'Must not create a persistent telemetry user ID');
  assert.ok(content.includes('sanitizeTelemetryEvent'), 'Must bound event metadata and omit raw searches');
  assert.ok(content.includes('aggregate_only'), 'Must retain unlinked aggregate counts after opt-out');
  assert.ok(content.includes('/api/telemetry'), 'Must post telemetry batches to /api/telemetry');
});

test('Edge Worker: Cloudflare Worker telemetry and query endpoints', () => {
  const workerPath = path.join(REPO_ROOT, 'cloudflare-worker', 'worker.js');
  assert.ok(fs.existsSync(workerPath), 'worker.js must exist');

  const content = fs.readFileSync(workerPath, 'utf8');
  assert.ok(content.includes('/api/telemetry'), 'Must handle /api/telemetry POST route');
  assert.ok(content.includes('/api/analytics/query'), 'Must handle /api/analytics/query route');
  assert.ok(content.includes('zero_search_ledger'), 'Must update zero_search_ledger in D1');
  assert.ok(content.includes('rage_click_ledger'), 'Must update rage_click_ledger in D1');
  assert.ok(!content.includes('cf.city'), 'Must not persist precise edge geolocation');
  assert.ok(content.includes('telemetry_aggregate_ledger'), 'Must store unlinked aggregate counts');
});

test('Database Schema: Cloudflare D1 SQL schema completeness', () => {
  const schemaPath = path.join(REPO_ROOT, 'cloudflare-worker', 'schema.sql');
  assert.ok(fs.existsSync(schemaPath), 'schema.sql must exist');

  const content = fs.readFileSync(schemaPath, 'utf8');
  assert.ok(content.includes('CREATE TABLE IF NOT EXISTS telemetry_sessions'), 'Must define telemetry_sessions table');
  assert.ok(content.includes('user_id TEXT'), 'Must include user_id in telemetry_sessions');
  assert.ok(content.includes('CREATE TABLE IF NOT EXISTS telemetry_users'), 'Must define telemetry_users table');
  assert.ok(content.includes('CREATE TABLE IF NOT EXISTS telemetry_events'), 'Must define telemetry_events table');
  assert.ok(content.includes('CREATE TABLE IF NOT EXISTS zero_search_ledger'), 'Must define zero_search_ledger table');
  assert.ok(content.includes('CREATE TABLE IF NOT EXISTS rage_click_ledger'), 'Must define rage_click_ledger table');
  assert.ok(content.includes('CREATE TABLE IF NOT EXISTS reading_dwell_ledger'), 'Must define reading_dwell_ledger table');
});

test('Management Dashboard: admin/dashboard.html interface integrity', () => {
  const dashPath = path.join(REPO_ROOT, 'admin', 'dashboard.html');
  assert.ok(fs.existsSync(dashPath), 'admin/dashboard.html must exist');

  const content = fs.readFileSync(dashPath, 'utf8');
  assert.ok(content.includes('id="kpiLiveSessions"'), 'Must have live sessions KPI');
  assert.ok(content.includes('id="kpiActiveSessions"'), 'Must have active sessions KPI');
  assert.ok(content.includes('id="kpiReturningUsers"'), 'Must have returning users KPI');
  assert.ok(content.includes('id="kpiTotalSessions"'), 'Must have total sessions KPI');
  assert.ok(content.includes('id="kpiZeroSearches"'), 'Must have zero searches KPI');
  assert.ok(content.includes('id="zeroSearchTableBody"'), 'Must have zero search demand table');
  assert.ok(content.includes('id="rageClickTableBody"'), 'Must have rage click table');
  assert.ok(content.includes('id="geoBars"'), 'Must have geographic visualizer');
  assert.ok(content.includes('id="adminTokenInput"'), 'Must have token authentication input');
  assert.ok(content.includes('id="possibilitiesContainer"'), 'Must have AI possibilities radar container');
  assert.ok(content.includes('id="exportDropdown"'), 'Must have export center dropdown');
  assert.ok(content.includes('id="btnPeriodToday"'), 'Must have comparative period controls');
  assert.ok(content.includes('data-tab="tabMonetization"'), 'Must have Monetization Cockpit tab');
  assert.ok(content.includes('id="kpiModalImpressions"'), 'Must have modal impressions KPI');
  assert.ok(content.includes('id="kpiConversionRate"'), 'Must have intent conversion rate KPI');
  assert.ok(content.includes('id="kpiGrossIntent"'), 'Must have gross intent value KPI');
  assert.ok(content.includes('id="chipDistributionContainer"'), 'Must have contribution chip matrix');
  assert.ok(content.includes('id="programmeSponsorshipTableBody"'), 'Must have programme readership & sponsorship table');
  assert.ok(content.includes('id="uiAttentionTableBody"'), 'Must have UI attention table');
  assert.ok(content.includes('id="monetizationHeuristicsContainer"'), 'Must have monetization heuristics container');
  assert.ok(content.includes('id="tabUsers"'), 'Must have Users & Flows tab');
  assert.ok(content.includes('id="usersTableBody"'), 'Must have tracked users table');
});

test('Local Dev Server: Telemetry Ingestion & Query APIs', async () => {
  const devServer = require('../dev_server.js');
  const port = 3039;

  await new Promise(resolve => devServer.listen(port, resolve));

  try {
    // 1. Test POST /api/telemetry with User Identification
    const postPayload = JSON.stringify({
      sid: 'test_session_123',
      uid: 'test_user_789',
      is_returning: 1,
      visit_count: 3,
      is_active: 1,
      profile: { touch: true, screen: '390x844' },
      events: [
        { t: 'zero_search', ts: 1200, url: '/', d: { q: 'bca cloud security', tab: 'UG' } },
        { t: 'rage_click', ts: 2400, url: '/', d: { selector: 'button#testBtn', text: 'Test' } }
      ]
    });

    const postRes = await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: 'localhost',
        port,
        path: '/api/telemetry',
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(postPayload) }
      }, res => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(data) }));
      });
      req.on('error', reject);
      req.write(postPayload);
      req.end();
    });

    assert.strictEqual(postRes.status, 200, 'POST /api/telemetry should return 200');
    assert.strictEqual(postRes.data.ok, true, 'Telemetry response should indicate ok: true');

    const anonymousPayload = JSON.stringify({ aggregate_only: true, aggregates: [{ event_type: 'search', route_category: 'search', count: 3 }] });
    const aggregateRes = await new Promise((resolve, reject) => {
      const req = http.request({ hostname: 'localhost', port, path: '/api/telemetry', method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(anonymousPayload) } }, res => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(data) }));
      });
      req.on('error', reject);
      req.write(anonymousPayload);
      req.end();
    });
    assert.strictEqual(aggregateRes.status, 200, 'Unlinked aggregate ingestion should not require a session ID');
    assert.strictEqual(aggregateRes.data.aggregate_only, true);
    assert.strictEqual(aggregateRes.data.accepted, 1);

    // 2. Test GET /api/analytics/query without token (should be 401 Unauthorized)
    const unauthRes = await new Promise((resolve, reject) => {
      http.get(`http://localhost:${port}/api/analytics/query?action=overview`, res => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(data) }));
      }).on('error', reject);
    });
    assert.strictEqual(unauthRes.status, 401, 'GET /api/analytics/query without token should return 401 Unauthorized');

    // 3. Test GET /api/analytics/query with valid token (should be 200 OK)
    const token = 'test_telemetry_secret_suite_2026';
    const getRes = await new Promise((resolve, reject) => {
      http.get(`http://localhost:${port}/api/analytics/query?action=overview&token=${encodeURIComponent(token)}`, res => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(data) }));
      }).on('error', reject);
    });

    assert.strictEqual(getRes.status, 200, 'GET /api/analytics/query should return 200');
    assert.ok(getRes.data.overview, 'Should return overview object');
    assert.ok('live_sessions' in getRes.data.overview, 'Should return live_sessions in overview');
    assert.ok('active_sessions' in getRes.data.overview, 'Should return active_sessions in overview');
    assert.ok('total_users' in getRes.data.overview, 'Should return total_users in overview');
    assert.ok('returning_users' in getRes.data.overview, 'Should return returning_users in overview');
    assert.strictEqual(getRes.data.overview.unlinked_aggregate_events, 3, 'Should expose opt-out aggregate funnel volume');
    assert.ok(getRes.data.overview.zero_searches_count >= 1, 'Should reflect zero searches');

    // 4. Test GET /api/analytics/query?action=funnel with token
    const funnelRes = await new Promise((resolve, reject) => {
      http.get(`http://localhost:${port}/api/analytics/query?action=funnel&token=${encodeURIComponent(token)}`, res => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(data) }));
      }).on('error', reject);
    });

    assert.strictEqual(funnelRes.status, 200, 'GET /api/analytics/query?action=funnel should return 200');
    assert.ok(funnelRes.data.funnel, 'Should return funnel object');
    assert.strictEqual(funnelRes.data.funnel.landing >= 1, true, 'Funnel should record landing session');

    // 5. Test GET /api/analytics/query?action=comparison
    const compRes = await new Promise((resolve, reject) => {
      http.get(`http://localhost:${port}/api/analytics/query?action=comparison&period=today&token=${encodeURIComponent(token)}`, res => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(data) }));
      }).on('error', reject);
    });
    assert.strictEqual(compRes.status, 200, 'GET /api/analytics/query?action=comparison should return 200');
    assert.ok(compRes.data.metrics, 'Should return comparison metrics');

    // 6. Test GET /api/analytics/query?action=possibilities
    const possRes = await new Promise((resolve, reject) => {
      http.get(`http://localhost:${port}/api/analytics/query?action=possibilities&token=${encodeURIComponent(token)}`, res => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(data) }));
      }).on('error', reject);
    });
    assert.strictEqual(possRes.status, 200, 'GET /api/analytics/query?action=possibilities should return 200');
    assert.ok(Array.isArray(possRes.data.possibilities), 'Should return possibilities array');

    // 7. Test GET /api/analytics/query?action=monetization
    const monRes = await new Promise((resolve, reject) => {
      http.get(`http://localhost:${port}/api/analytics/query?action=monetization&token=${encodeURIComponent(token)}`, res => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(data) }));
      }).on('error', reject);
    });
    assert.strictEqual(monRes.status, 200, 'GET /api/analytics/query?action=monetization should return 200');
    assert.ok(monRes.data.monetization, 'Should return monetization object');
    assert.ok('impressions' in monRes.data.monetization, 'Should have impressions');
    assert.ok('conversion_rate' in monRes.data.monetization, 'Should have conversion_rate');
    assert.ok('chip_breakdown' in monRes.data.monetization, 'Should have chip_breakdown');

    // 8. Test GET /api/analytics/query?action=ui_attention
    const attRes = await new Promise((resolve, reject) => {
      http.get(`http://localhost:${port}/api/analytics/query?action=ui_attention&token=${encodeURIComponent(token)}`, res => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(data) }));
      }).on('error', reject);
    });
    assert.strictEqual(attRes.status, 200, 'GET /api/analytics/query?action=ui_attention should return 200');
    assert.ok(attRes.data.ui_attention, 'Should return ui_attention object');
    assert.ok(Array.isArray(attRes.data.ui_attention.top_clicked_elements), 'Should have top_clicked_elements');

    // 9. Test GET /api/analytics/query?action=ui_heuristics
    const heurRes = await new Promise((resolve, reject) => {
      http.get(`http://localhost:${port}/api/analytics/query?action=ui_heuristics&token=${encodeURIComponent(token)}`, res => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(data) }));
      }).on('error', reject);
    });
    assert.strictEqual(heurRes.status, 200, 'GET /api/analytics/query?action=ui_heuristics should return 200');
    assert.ok(Array.isArray(heurRes.data.ui_heuristics), 'Should return ui_heuristics array');

    // 10. Test Export formats: JSON, CSV, and AI Prompt
    const exportJsonRes = await new Promise((resolve, reject) => {
      http.get(`http://localhost:${port}/api/analytics/query?action=export&format=json&token=${encodeURIComponent(token)}`, res => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, data: JSON.parse(data) }));
      }).on('error', reject);
    });
    assert.strictEqual(exportJsonRes.status, 200, 'Export JSON should return 200');
    assert.ok(exportJsonRes.data.overview && typeof exportJsonRes.data.overview.total_sessions === 'number', 'Export JSON should contain overview metrics');
    assert.ok(Array.isArray(exportJsonRes.data.users) && Array.isArray(exportJsonRes.data.programme_leaderboard), 'Export JSON should contain users and programme_leaderboard arrays');

    const exportAiRes = await new Promise((resolve, reject) => {
      http.get(`http://localhost:${port}/api/analytics/query?action=export&format=ai_prompt&token=${encodeURIComponent(token)}`, res => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, data }));
      }).on('error', reject);
    });
    assert.strictEqual(exportAiRes.status, 200, 'Export AI prompt should return 200');
    assert.ok(exportAiRes.data.includes('AI UX Optimization Brief'), 'Export AI prompt should contain markdown header');

    // 11. Test POST /api/feedback, GET action=feedback, POST action=feedback_status, and GET action=reader_perf
    const fbPayload = JSON.stringify({
      sid: 'test_session_123',
      uid: 'test_user_789',
      kind: 'feedback',
      category: 'PDF Reader',
      sentiment: 'helpful',
      message: 'In-PDF search feels responsive',
      contact: 'student@example.edu',
      diagnostics: { app_version: 'v2.0.1', theme: 'dark' }
    });
    const fbPost = await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: 'localhost',
        port,
        path: '/api/feedback',
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(fbPayload) }
      }, res => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(data) }));
      });
      req.on('error', reject);
      req.write(fbPayload);
      req.end();
    });
    assert.strictEqual(fbPost.status, 200, 'POST /api/feedback should return 200');
    assert.strictEqual(fbPost.data.ok, true, 'POST /api/feedback should indicate ok: true');

    const fbListRes = await new Promise((resolve, reject) => {
      http.get(`http://localhost:${port}/api/analytics/query?action=feedback&kind=all`, {
        headers: { Authorization: `Bearer ${token}` }
      }, res => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(data) }));
      }).on('error', reject);
    });
    assert.strictEqual(fbListRes.status, 200, 'GET feedback with Bearer header should return 200');
    assert.ok(fbListRes.data.feedback && Array.isArray(fbListRes.data.feedback.items), 'Feedback list should return items array');
    assert.ok(fbListRes.data.feedback.items.length >= 1, 'Submitted feedback should persist in ledger');

    const firstFbId = fbListRes.data.feedback.items[0].id;
    const statusBody = JSON.stringify({ id: firstFbId, status: 'reviewed' });
    const fbStatusRes = await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: 'localhost',
        port,
        path: '/api/analytics/query?action=feedback_status',
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(statusBody)
        }
      }, res => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(data) }));
      });
      req.on('error', reject);
      req.write(statusBody);
      req.end();
    });
    assert.strictEqual(fbStatusRes.status, 200, 'POST feedback_status should return 200');
    assert.strictEqual(fbStatusRes.data.status, 'reviewed', 'Feedback status should update to reviewed');

    const perfRes = await new Promise((resolve, reject) => {
      http.get(`http://localhost:${port}/api/analytics/query?action=reader_perf`, {
        headers: { Authorization: `Bearer ${token}` }
      }, res => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(data) }));
      }).on('error', reject);
    });
    assert.strictEqual(perfRes.status, 200, 'GET reader_perf with Bearer header should return 200');
    assert.ok(perfRes.data.reader_perf && 'first_page_p50_ms' in perfRes.data.reader_perf, 'reader_perf should include metrics');
    assert.strictEqual(perfRes.data.reader_perf.vitals.method, 'p75', 'Web Vitals should use p75 aggregation');

    // 11b. Test Per-User Flow Timeline, Lag Sensors, Monotonic Funnel & Deduplicated Monetization
    const flowPayload = JSON.stringify({
      sid: 'test_session_flow_99',
      uid: 'test_user_flow_99',
      sync_user: 1,
      is_returning: 0,
      visit_count: 1,
      is_active: 1,
      profile: { touch: true, screen: '390x844', ram_gb: 4, pwa: true, theme: 'dark', net_type: '4g' },
      events: [
        { t: 'app_boot', ts: 100, url: '/', d: { version: 'v2.0.1' } },
        { t: 'search', ts: 500, url: '/search?q=bca', d: { q: 'bca' } },
        { t: 'subject_open', ts: 900, url: '/course/B21CA01DC', d: { code: 'B21CA01DC', prog: 'BCA', lv: 'UG' } },
        { t: 'reader_load', ts: 1400, url: '/reader', d: { prog: 'BCA', lv: 'UG', first_page_ms: 420, source: 'proxy' } },
        { t: 'ui_lag', ts: 1900, url: '/reader', d: { duration_ms: 185, route: 'reader' } },
        { t: 'support_modal_open', ts: 2500, url: '/reader', d: { context: 'download' } },
        { t: 'support_upi_click', ts: 2800, url: '/reader', d: { amount: 25, dwell_ms: 1200 } },
        { t: 'support_copy_upi', ts: 3000, url: '/reader', d: { amount: 50 } }
      ]
    });
    const flowPost = await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: 'localhost',
        port,
        path: '/api/telemetry',
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(flowPayload) }
      }, res => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(data) }));
      });
      req.on('error', reject);
      req.write(flowPayload);
      req.end();
    });
    assert.strictEqual(flowPost.status, 200, 'POST flow telemetry should return 200');

    const usersRes = await new Promise((resolve, reject) => {
      http.get(`http://localhost:${port}/api/analytics/query?action=users`, {
        headers: { Authorization: `Bearer ${token}` }
      }, res => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(data) }));
      }).on('error', reject);
    });
    assert.strictEqual(usersRes.status, 200, 'GET action=users should return 200');
    const trackedFlowUser = usersRes.data.users.list.find(u => u.user_id === 'test_user_flow_99');
    assert.strictEqual(trackedFlowUser, undefined, 'Cross-visit user profiles must not be persisted');

    const timelineRes = await new Promise((resolve, reject) => {
      http.get(`http://localhost:${port}/api/analytics/query?action=user_timeline&uid=test_user_flow_99`, {
        headers: { Authorization: `Bearer ${token}` }
      }, res => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(data) }));
      }).on('error', reject);
    });
    assert.strictEqual(timelineRes.status, 200, 'GET action=user_timeline should return 200');
    assert.strictEqual(timelineRes.data.timeline.length, 0, 'User-linked timelines must not be retained');

    const seqFunnelRes = await new Promise((resolve, reject) => {
      http.get(`http://localhost:${port}/api/analytics/query?action=funnel`, {
        headers: { Authorization: `Bearer ${token}` }
      }, res => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(data) }));
      }).on('error', reject);
    });
    const sf = seqFunnelRes.data.funnel;
    assert.ok(sf.landing >= sf.searched && sf.searched >= sf.inspected && sf.inspected >= sf.completed, 'Funnel must remain strictly monotonic');
    assert.ok(sf.completed >= 1, 'Sequential journey test_user_flow_99 should complete stage 4');

    const monDedupRes = await new Promise((resolve, reject) => {
      http.get(`http://localhost:${port}/api/analytics/query?action=monetization`, {
        headers: { Authorization: `Bearer ${token}` }
      }, res => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(data) }));
      }).on('error', reject);
    });
    assert.ok(monDedupRes.data.monetization.conversion_rate <= 100, 'Conversion rate must never exceed 100%');
    assert.strictEqual(monDedupRes.data.monetization.total_intents, 1, 'Repeated support intents in one session should deduplicate to 1');
    assert.strictEqual(monDedupRes.data.monetization.gross_intent_inr, 50, 'Deduplicated session intent INR should take session max (50)');

    // 11c. Signal-First ui_attention_summary, programme_leaderboard rollup, Storage Stats, Prune & Multi-Section Export
    const attSummaryPayload = JSON.stringify({
      sid: 'test_session_flow_99',
      uid: 'test_user_flow_99',
      sync_session: 0,
      events: [
        {
          t: 'ui_attention_summary',
          ts: 3100,
          url: '/course/B21CA01DC',
          d: {
            items: [
              { selector: 'button.download-pdf', zone: 'action', text: '=CMD("calc")', count: 6, avg_x_pct: 48, avg_y_pct: 62 }
            ]
          }
        }
      ]
    });
    const attPost = await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: 'localhost',
        port,
        path: '/api/telemetry',
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(attSummaryPayload) }
      }, res => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(data) }));
      });
      req.on('error', reject);
      req.write(attSummaryPayload);
      req.end();
    });
    assert.strictEqual(attPost.status, 200, 'POST ui_attention_summary should return 200');

    const attCheck = await new Promise((resolve, reject) => {
      http.get(`http://localhost:${port}/api/analytics/query?action=ui_attention`, {
        headers: { Authorization: `Bearer ${token}` }
      }, res => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(data) }));
      }).on('error', reject);
    });
    assert.ok(attCheck.data.ui_attention.top_clicked_elements.some(e => e.selector === 'button.download-pdf' && e.clicks >= 6), 'ui_attention_ledger should aggregate summary clicks');

    const lbCheck = await new Promise((resolve, reject) => {
      http.get(`http://localhost:${port}/api/analytics/query?action=programme_leaderboard&timeframe=all`, {
        headers: { Authorization: `Bearer ${token}` }
      }, res => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(data) }));
      }).on('error', reject);
    });
    assert.strictEqual(lbCheck.status, 200, 'GET action=programme_leaderboard should return 200');
    assert.ok(!lbCheck.data.leaderboard.some(r => r.programme === 'BCA'), 'Course and programme detail must not be retained in event telemetry');

    const csvRes = await new Promise((resolve, reject) => {
      http.get(`http://localhost:${port}/api/analytics/query?action=export&format=csv&timeframe=all`, {
        headers: { Authorization: `Bearer ${token}` }
      }, res => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => resolve({ status: res.statusCode, data }));
      }).on('error', reject);
    });
    assert.strictEqual(csvRes.status, 200, 'Export CSV should return 200');
    assert.ok(csvRes.data.includes('PROGRAMME DEMAND LEADERBOARD'), 'CSV export should contain multi-section headings');
    assert.ok(!csvRes.data.includes('=CMD'), 'Free-text telemetry payloads must be removed before any export');

    const perfPromptRes = await new Promise((resolve, reject) => {
      http.get(`http://localhost:${port}/api/analytics/query?action=export&format=ai_prompt&section=perf&timeframe=30d`, {
        headers: { Authorization: `Bearer ${token}` }
      }, res => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => resolve({ status: res.statusCode, data }));
      }).on('error', reject);
    });
    assert.strictEqual(perfPromptRes.status, 200, 'Section-scoped AI prompt export should return 200');
    assert.ok(perfPromptRes.data.includes('PERF · 30D') && perfPromptRes.data.includes('Reader Performance'), 'Section-scoped prompt should include section header');

    const storageRes = await new Promise((resolve, reject) => {
      http.get(`http://localhost:${port}/api/analytics/query?action=storage_stats`, {
        headers: { Authorization: `Bearer ${token}` }
      }, res => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(data) }));
      }).on('error', reject);
    });
    assert.strictEqual(storageRes.status, 200, 'GET action=storage_stats should return 200');
    assert.ok(storageRes.data.tables && 'telemetry_events' in storageRes.data.tables && 'programme_ledger' in storageRes.data.tables, 'storage_stats should expose table row counts');

    const pruneRes = await new Promise((resolve, reject) => {
      const body = JSON.stringify({ confirm: 'PRUNE' });
      const req = http.request({
        hostname: 'localhost',
        port,
        path: '/api/analytics/query?action=prune_telemetry',
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body)
        }
      }, res => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(data) }));
      });
      req.on('error', reject);
      req.write(body);
      req.end();
    });
    assert.strictEqual(pruneRes.status, 200, 'POST action=prune_telemetry should return 200');
    assert.strictEqual(pruneRes.data.ok, true, 'prune_telemetry should return ok: true');
    assert.ok(typeof pruneRes.data.deleted_rows === 'number', 'prune_telemetry should return deleted_rows count');

    // 12. Test POST action=reset_telemetry (requires confirmation, resets all counters to zero)
    const badReset = await new Promise((resolve, reject) => {
      const body = JSON.stringify({ confirm: 'NOPE' });
      const req = http.request({
        hostname: 'localhost',
        port,
        path: '/api/analytics/query?action=reset_telemetry',
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body)
        }
      }, res => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(data) }));
      });
      req.on('error', reject);
      req.write(body);
      req.end();
    });
    assert.strictEqual(badReset.status, 400, 'reset_telemetry without confirmation must return 400');

    const goodReset = await new Promise((resolve, reject) => {
      const body = JSON.stringify({ confirm: 'RESET_ALL_TELEMETRY' });
      const req = http.request({
        hostname: 'localhost',
        port,
        path: '/api/analytics/query?action=reset_telemetry',
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body)
        }
      }, res => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(data) }));
      });
      req.on('error', reject);
      req.write(body);
      req.end();
    });
    assert.strictEqual(goodReset.status, 200, 'reset_telemetry with valid confirmation should return 200');
    assert.strictEqual(goodReset.data.ok, true, 'reset_telemetry should return ok: true');

    const afterOv = await new Promise((resolve, reject) => {
      http.get(`http://localhost:${port}/api/analytics/query?action=overview`, {
        headers: { Authorization: `Bearer ${token}` }
      }, res => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(data) }));
      }).on('error', reject);
    });
    assert.strictEqual(afterOv.data.overview.total_sessions, 0, 'After reset, total_sessions must be 0');
    assert.strictEqual(afterOv.data.overview.zero_searches_count, 0, 'After reset, zero_searches_count must be 0');
  } finally {
    await new Promise(resolve => devServer.close(resolve));
    try { fs.unlinkSync(process.env.SGOU_TELEMETRY_DB); } catch (_) {}
  }
});

test('Edge Worker D1 Auto-Migration: upgrades legacy telemetry_users without total_events or ledger tables', async () => {
  const { DatabaseSync } = require('node:sqlite');
  const { pathToFileURL } = require('node:url');
  const legacyDb = new DatabaseSync(':memory:');
  legacyDb.exec(`
    CREATE TABLE telemetry_sessions (
      session_id TEXT PRIMARY KEY, user_id TEXT, is_returning INTEGER DEFAULT 0, visit_count INTEGER DEFAULT 1,
      is_active INTEGER DEFAULT 0, country TEXT, region TEXT, city TEXT, postal_code TEXT,
      latitude REAL, longitude REAL, isp TEXT, colo TEXT, device_type TEXT, screen_res TEXT, viewport TEXT,
      dpr REAL, ram_gb REAL, cpu_cores INTEGER, touch INTEGER DEFAULT 0, is_pwa INTEGER DEFAULT 0,
      network_type TEXT, downlink_mbps REAL, rtt_ms INTEGER, save_data INTEGER DEFAULT 0, theme TEXT,
      start_time TIMESTAMP DEFAULT CURRENT_TIMESTAMP, last_active TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE telemetry_users (
      user_id TEXT PRIMARY KEY, first_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP, last_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      total_sessions INTEGER DEFAULT 1, total_downloads INTEGER DEFAULT 0, total_reads INTEGER DEFAULT 0,
      country TEXT, region TEXT, city TEXT, device_type TEXT, preferred_programme TEXT
    );
    CREATE TABLE telemetry_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL, user_id TEXT, event_type TEXT NOT NULL,
      page_url TEXT, time_offset_ms INTEGER, selector TEXT, text_snippet TEXT, details_json TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    INSERT INTO telemetry_users (user_id, total_sessions, total_reads, city, device_type) VALUES ('usr_legacy_1', 2, 1, 'Kochi', 'mobile');
    INSERT INTO telemetry_events (session_id, user_id, event_type, page_url) VALUES ('s_old', 'usr_legacy_1', 'js_error', '/');
  `);

  function wrapStmt(sql, boundArgs = []) {
    const stmt = legacyDb.prepare(sql);
    const makeOps = (args) => ({
      bind: (...nextArgs) => makeOps(nextArgs),
      async all() { return { results: stmt.all(...args), success: true }; },
      async first() { return stmt.get(...args) || null; },
      async run() {
        const res = stmt.run(...args);
        return { success: true, meta: { changes: Number(res.changes) || 0, last_row_id: Number(res.lastInsertRowid) || 0 } };
      },
      _execRaw() {
        const isQuery = /^\s*(SELECT|PRAGMA|WITH)\b/i.test(sql);
        if (isQuery) return { results: stmt.all(...args), success: true };
        const res = stmt.run(...args);
        return { results: [], success: true, meta: { changes: Number(res.changes) || 0 } };
      }
    });
    return makeOps(boundArgs);
  }

  const fakeD1 = {
    prepare: (sql) => wrapStmt(sql),
    async batch(stmts) { return stmts.map(s => s._execRaw()); }
  };

  const mod = await import(pathToFileURL(path.join(REPO_ROOT, 'cloudflare-worker', 'worker.js')).href);
  const worker = mod.default;
  const env = { DB: fakeD1, ADMIN_SECRET: 'test_worker_secret_d1' };
  const headers = { Authorization: 'Bearer test_worker_secret_d1' };

  const usersResp = await worker.fetch(new Request('https://sgou-pdf-proxy.researcher-tizar.workers.dev/api/analytics/query?action=users&filter=all', { headers }), env, {});
  assert.strictEqual(usersResp.status, 200, 'Worker ?action=users on legacy D1 should auto-migrate and return 200');
  const usersJson = await usersResp.json();
  const migratedUser = usersJson.users.list.find(u => u.user_id === 'usr_legacy_1');
  assert.ok(migratedUser, 'Legacy user should appear after auto-migration');
  assert.strictEqual(migratedUser.events_count, 1, 'Migration backfill should populate total_events from existing events');
  assert.strictEqual(migratedUser.error_count, 1, 'Migration backfill should populate total_errors from existing events');

  const lbResp = await worker.fetch(new Request('https://sgou-pdf-proxy.researcher-tizar.workers.dev/api/analytics/query?action=programme_leaderboard', { headers }), env, {});
  assert.strictEqual(lbResp.status, 200, 'Worker ?action=programme_leaderboard should succeed with newly created ledger table');
});
