(function () {
  'use strict';

  function boot() {
    const CONFIG = window.SGOU_CONFIG || {};
    const WORKER_URL = String(CONFIG.ANALYTICS_API || CONFIG.WORKER_URL || 'https://sgou-pdf-proxy.researcher-tizar.workers.dev').replace(/\/+$/, '');
    const isLocalHost = /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(window.location.hostname);

    let activeDataSource = isLocalHost ? (localStorage.getItem('sgou_admin_source') || 'local') : 'remote';
    let currentToken = localStorage.getItem('sgou_admin_token') || sessionStorage.getItem('sgou_admin_token') || '';
    let currentPeriod = 'today';
    let activeTab = 'tabPulse';
    let activeFeedbackKind = 'all';

    let lastOverviewData = {};
    let lastDeviceData = [];
    let lastZeroSearches = [];
    let lastRageClicks = [];
    let lastRecentEvents = [];
    let lastFeedbackItems = [];
    let lastPerfErrors = [];
    let lastLatencyMs = 0;
    let cacheHits = 0;
    let cacheTotal = 0;
    let lastTriggerEl = null;

    const QUERY_CACHE_TTL_MS = 20000;
    const queryClientCache = new Map();
    const POLL_INTERVAL_MS = 30000;
    let pollTimer = null;

    // DOM refs
    const dataSourceContainer = document.getElementById('dataSourceContainer');
    const authStatusBadge = document.getElementById('authStatusBadge');
    const lastUpdatedTimestamp = document.getElementById('lastUpdatedTimestamp');
    const adminTokenInput = document.getElementById('adminTokenInput');
    const saveTokenBtn = document.getElementById('saveTokenBtn');
    const themeToggleBtn = document.getElementById('themeToggleBtn');
    const refreshBtn = document.getElementById('refreshBtn');

    const healthEdgeLatency = document.getElementById('healthEdgeLatency');
    const healthCacheEfficiency = document.getElementById('healthCacheEfficiency');
    const rtActive5m = document.getElementById('rtActive5m');
    const rtActive30m = document.getElementById('rtActive30m');
    const rtLiveUsers = document.getElementById('rtLiveUsers');

    const drilldownModal = document.getElementById('drilldownModal');
    const drilldownTitle = document.getElementById('drilldownTitle');
    const drilldownSubtitle = document.getElementById('drilldownSubtitle');
    const drilldownBody = document.getElementById('drilldownBody');
    const drilldownMeta = document.getElementById('drilldownMeta');
    const drilldownCloseBtn = document.getElementById('drilldownCloseBtn');
    const drilldownDoneBtn = document.getElementById('drilldownDoneBtn');
    const cockpitToast = document.getElementById('cockpitToast');
    const toastMsg = document.getElementById('toastMsg');

    // Theme init
    const savedTheme = localStorage.getItem('sgou_admin_theme') || localStorage.getItem('sgou_theme') || 'dark';
    document.documentElement.setAttribute('data-theme', savedTheme === 'light' ? 'light' : 'dark');
    themeToggleBtn?.addEventListener('click', () => {
      const cur = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
      const next = cur === 'light' ? 'dark' : 'light';
      document.documentElement.setAttribute('data-theme', next);
      localStorage.setItem('sgou_admin_theme', next);
      showToast('Theme switched to ' + next + ' mode');
    });

    if (adminTokenInput && currentToken) {
      adminTokenInput.value = currentToken;
    }

    function escapeHtml(str) {
      return String(str == null ? '' : str).replace(/[&<>"']/g, m => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
      })[m]);
    }

    function showToast(msg) {
      if (!cockpitToast || !toastMsg) return;
      toastMsg.textContent = msg;
      cockpitToast.classList.add('show');
      clearTimeout(showToast._t);
      showToast._t = setTimeout(() => cockpitToast.classList.remove('show'), 2800);
    }

    function getApiBase() {
      if (isLocalHost && activeDataSource === 'local') {
        return window.location.origin;
      }
      return WORKER_URL;
    }

    function renderDataSourceToggle() {
      if (!dataSourceContainer || !isLocalHost) return;
      dataSourceContainer.innerHTML =
        '<div class="datasource-group">' +
          '<button type="button" class="ds-btn ' + (activeDataSource === 'local' ? 'active' : '') + '" data-ds="local">Local SQLite</button>' +
          '<button type="button" class="ds-btn ' + (activeDataSource === 'remote' ? 'active' : '') + '" data-ds="remote">Cloudflare D1</button>' +
        '</div>';
      dataSourceContainer.querySelectorAll('[data-ds]').forEach(btn => {
        btn.addEventListener('click', () => {
          activeDataSource = btn.getAttribute('data-ds') === 'local' ? 'local' : 'remote';
          localStorage.setItem('sgou_admin_source', activeDataSource);
          queryClientCache.clear();
          renderDataSourceToggle();
          loadAllData(true);
        });
      });
    }

    function updateHealthDiagnostics() {
      if (healthEdgeLatency) {
        healthEdgeLatency.textContent = lastLatencyMs > 0 ? lastLatencyMs + ' ms' : 'Measured on sync';
      }
      if (healthCacheEfficiency) {
        const pct = cacheTotal > 0 ? Math.round((cacheHits / cacheTotal) * 100) : 0;
        healthCacheEfficiency.textContent = cacheTotal > 0 ? pct + '% (' + cacheHits + '/' + cacheTotal + ')' : '0% (cold)';
      }
    }

    async function fetchApi(action, extraParams = '', opts = {}) {
      if (!currentToken) {
        if (authStatusBadge) {
          authStatusBadge.innerHTML = '<span class="badge badge-warning">Enter Admin Secret Token to authenticate</span>';
        }
        throw new Error('Missing admin secret token');
      }

      const method = (opts.method || 'GET').toUpperCase();
      const skipCache = Boolean(opts.skipCache || method !== 'GET');
      const cacheKey = getApiBase() + '|' + action + '|' + extraParams;

      if (!skipCache) {
        cacheTotal++;
        const cached = queryClientCache.get(cacheKey);
        if (cached && (Date.now() - cached.ts < QUERY_CACHE_TTL_MS)) {
          cacheHits++;
          updateHealthDiagnostics();
          return cached.data;
        }
      }

      const url = getApiBase() + '/api/analytics/query?action=' + encodeURIComponent(action) + extraParams;
      const t0 = performance.now();
      const res = await fetch(url, {
        method,
        headers: {
          'Authorization': 'Bearer ' + currentToken,
          ...(opts.body ? { 'Content-Type': 'application/json' } : {})
        },
        body: opts.body ? JSON.stringify(opts.body) : undefined
      });
      lastLatencyMs = Math.max(1, Math.round(performance.now() - t0));

      if (res.status === 401) {
        if (authStatusBadge) {
          authStatusBadge.innerHTML = '<span class="badge badge-danger">[401] Unauthorized — Check Admin Token</span>';
        }
        throw new Error('HTTP 401 Unauthorized');
      }
      if (res.status === 429) {
        if (authStatusBadge) {
          authStatusBadge.innerHTML = '<span class="badge badge-danger">[429] Rate Limited</span>';
        }
        throw new Error('HTTP 429 Rate Limited');
      }
      if (res.status === 500) {
        const errData = await res.json().catch(() => ({}));
        const msg = errData.error || 'Server error';
        if (authStatusBadge) {
          authStatusBadge.innerHTML = '<span class="badge badge-danger">[500] ' + escapeHtml(msg) + '</span>';
        }
        throw new Error(msg);
      }
      if (res.status === 400) {
        const errData = await res.json().catch(() => ({}));
        return { error: errData.error || 'HTTP 400', fallback: true };
      }
      if (!res.ok) throw new Error('HTTP ' + res.status);

      if (authStatusBadge) {
        const sourceLabel = (isLocalHost && activeDataSource === 'local') ? 'Local SQLite (.db)' : 'Cloudflare D1 Edge';
        authStatusBadge.innerHTML = '<span class="badge badge-success">[OK] Online (' + sourceLabel + ')</span>';
      }

      const data = await res.json();
      if (!skipCache) {
        queryClientCache.set(cacheKey, { ts: Date.now(), data });
      }
      updateHealthDiagnostics();
      return data;
    }

    function openDrilldown(title, subtitle, bodyHtml, metaText = 'SGOU Intelligence Telemetry') {
      if (!drilldownModal) return;
      lastTriggerEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (drilldownTitle) drilldownTitle.textContent = title;
      if (drilldownSubtitle) drilldownSubtitle.textContent = subtitle;
      if (drilldownBody) drilldownBody.innerHTML = bodyHtml;
      if (drilldownMeta) drilldownMeta.textContent = metaText;
      drilldownModal.classList.add('open');
      setTimeout(() => drilldownCloseBtn?.focus(), 20);
    }

    function closeDrilldown() {
      if (!drilldownModal) return;
      drilldownModal.classList.remove('open');
      lastTriggerEl?.focus?.();
    }

    drilldownCloseBtn?.addEventListener('click', closeDrilldown);
    drilldownDoneBtn?.addEventListener('click', closeDrilldown);
    drilldownModal?.addEventListener('click', e => {
      if (e.target === drilldownModal) closeDrilldown();
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && drilldownModal?.classList.contains('open')) {
        closeDrilldown();
      }
    });

    function parseUtcDate(str) {
      if (!str) return null;
      const iso = str.includes('T') ? str : str.replace(' ', 'T') + 'Z';
      const d = new Date(iso);
      return Number.isNaN(d.getTime()) ? new Date(str) : d;
    }

    function formatEventTime(str) {
      const d = parseUtcDate(str);
      if (!d || Number.isNaN(d.getTime())) return String(str || '—');
      return d.toLocaleString('en-IN', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      });
    }

    function setElText(id, val) {
      const el = document.getElementById(id);
      if (el) el.textContent = String(val);
    }

    function renderOverview(data) {
      lastOverviewData = data || {};
      const ov = data?.overview || {};
      setElText('kpiLiveSessions', ov.live_sessions ?? 0);
      setElText('kpiLiveUsersCard', ov.live_users ?? ov.live_sessions ?? 0);
      setElText('kpiActiveSessions', ov.active_sessions ?? 0);
      setElText('kpiReturningUsers', ov.returning_users ?? 0);
      setElText('kpiTotalSessions', ov.total_sessions ?? 0);
      setElText('kpiZeroSearches', ov.zero_searches_count ?? 0);
      setElText('kpiAvgDwell', (ov.avg_dwell_seconds ?? 0) + 's');
      renderFrictionIndex(ov);
    }

    function renderRealtime(data) {
      const rt = data?.realtime || {};
      if (rtActive5m) rtActive5m.textContent = String(rt.active_5m ?? rt.live_sessions ?? 0);
      if (rtActive30m) rtActive30m.textContent = String(rt.active_30m ?? 0);
      if (rtLiveUsers) rtLiveUsers.textContent = String(rt.live_users ?? 0);
      setElText('kpiLiveSessions', rt.live_sessions ?? 0);
      setElText('kpiLiveUsersCard', rt.live_users ?? 0);
    }

    function renderDeltas(comp) {
      const metrics = comp?.metrics || {};
      const map = [
        ['deltaTotalSessions', metrics.sessions],
        ['deltaZeroSearches', metrics.searches],
        ['deltaRageClicks', metrics.rage_clicks],
        ['deltaDownloads', metrics.downloads]
      ];
      map.forEach(([id, item]) => {
        const el = document.getElementById(id);
        if (!el || !item) return;
        const pct = Number(item.delta_pct) || 0;
        el.textContent = (pct >= 0 ? '+' : '') + pct + '% vs prior';
        el.className = 'kpi-delta ' + (pct >= 0 ? 'up' : 'down');
      });
    }

    function renderTimeSeriesChart(tsData) {
      const wrap = document.getElementById('timeSeriesChartContainer');
      if (!wrap) return;
      const daily = tsData?.timeseries?.daily || [];
      if (!daily.length) {
        wrap.innerHTML = '<p style="color:var(--ink-muted); text-align:center; padding:2rem 0;">No daily session series yet.</p>';
        return;
      }
      const maxVal = Math.max(...daily.map(d => Number(d.sessions) || 0), 1);
      const w = 520;
      const h = 150;
      const pad = 18;
      const stepX = daily.length > 1 ? (w - pad * 2) / (daily.length - 1) : 0;
      const pts = daily.map((d, i) => {
        const x = pad + (daily.length === 1 ? (w - pad * 2) / 2 : i * stepX);
        const y = h - pad - ((Number(d.sessions) || 0) / maxVal) * (h - pad * 2);
        return { x, y, label: d.date_label, val: Number(d.sessions) || 0 };
      });
      const poly = pts.map(p => p.x.toFixed(1) + ',' + p.y.toFixed(1)).join(' ');
      const area = pts.length > 1
        ? poly + ' ' + pts[pts.length - 1].x.toFixed(1) + ',' + (h - pad) + ' ' + pts[0].x.toFixed(1) + ',' + (h - pad)
        : '';

      wrap.innerHTML =
        '<svg viewBox="0 0 ' + w + ' ' + h + '" style="width:100%; height:170px; overflow:visible;">' +
          (area ? '<polygon points="' + area + '" fill="var(--accent-soft)" />' : '') +
          (pts.length > 1 ? '<polyline fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" points="' + poly + '" />' : '') +
          pts.map(p => '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="4" fill="var(--brass, var(--accent))"><title>' + escapeHtml(p.label) + ': ' + p.val + '</title></circle>').join('') +
        '</svg>' +
        '<div style="display:flex; justify-content:space-between; font-size:0.72rem; color:var(--ink-muted); font-family:var(--font-mono);">' +
          '<span>' + escapeHtml(daily[0].date_label) + '</span>' +
          '<span>Peak: ' + maxVal + ' sessions/day</span>' +
          '<span>' + escapeHtml(daily[daily.length - 1].date_label) + '</span>' +
        '</div>';
    }

    function renderDeviceDonut(devData) {
      const wrap = document.getElementById('deviceDonutWrap');
      if (!wrap) return;
      const devices = devData?.devices || [];
      lastDeviceData = devices;
      const total = devices.reduce((s, d) => s + (Number(d.count) || 0), 0);
      if (!total) {
        wrap.innerHTML = '<p style="color:var(--ink-muted);">No hardware telemetry yet.</p>';
        return;
      }
      const colors = ['var(--accent)', 'var(--info)', 'var(--warning)', 'var(--success)'];
      let offset = 0;
      const r = 42;
      const circ = 2 * Math.PI * r;
      const circles = devices.map((d, i) => {
        const val = Number(d.count) || 0;
        const dash = (val / total) * circ;
        const c = '<circle cx="55" cy="55" r="' + r + '" fill="transparent" stroke="' + colors[i % colors.length] + '" stroke-width="14" stroke-dasharray="' + dash.toFixed(1) + ' ' + circ.toFixed(1) + '" stroke-dashoffset="-' + offset.toFixed(1) + '" />';
        offset += dash;
        return c;
      }).join('');

      const legend = devices.map((d, i) => {
        const pct = Math.round(((Number(d.count) || 0) / total) * 100);
        return '<div style="display:flex; align-items:center; justify-content:space-between; gap:1rem; font-size:0.78rem;">' +
          '<span style="display:flex; align-items:center; gap:6px;"><span style="width:9px;height:9px;border-radius:50%;background:' + colors[i % colors.length] + ';"></span>' + escapeHtml(d.device_type || 'unknown') + '</span>' +
          '<strong style="font-family:var(--font-mono);">' + pct + '% (' + (d.count || 0) + ')</strong>' +
        '</div>';
      }).join('');

      wrap.innerHTML =
        '<svg width="110" height="110" viewBox="0 0 110 110" style="transform:rotate(-90deg); flex-shrink:0;">' + circles + '</svg>' +
        '<div style="display:flex; flex-direction:column; gap:0.45rem; flex:1;">' + legend + '</div>';
    }

    function renderFunnel(fnData) {
      const wrap = document.getElementById('funnelContainer');
      if (!wrap) return;
      const f = fnData?.funnel || {};
      const steps = [
        { label: '1. App Landing Sessions', count: f.landing || 0, pct: 100, note: 'All unique entry sessions' },
        { label: '2. Syllabus Search Engaged', count: f.searched || 0, pct: f.pct_searched || 0, note: (f.step_1_to_2_drop || 0) + '% drop from landing' },
        { label: '3. Subject & Material Open', count: f.inspected || 0, pct: f.pct_inspected || 0, note: (f.step_2_to_3_drop || 0) + '% step drop' },
        { label: '4. PDF Read / Offline Save', count: f.completed || 0, pct: f.pct_completed || 0, note: (f.overall_conversion || 0) + '% end-to-end conversion' }
      ];
      wrap.innerHTML = steps.map(s =>
        '<div class="funnel-step">' +
          '<div class="bar-info"><strong>' + escapeHtml(s.label) + '</strong><span style="font-family:var(--font-mono);">' + s.count + ' (' + s.pct + '%)</span></div>' +
          '<div class="bar-track" style="margin-top:0.35rem;"><div class="bar-fill" style="width:' + Math.min(100, Math.max(2, s.pct)) + '%;"></div></div>' +
          '<div style="font-size:0.72rem; color:var(--ink-muted); margin-top:0.25rem;">' + escapeHtml(s.note) + '</div>' +
        '</div>'
      ).join('');
    }

    function renderHourlyStudyHeatmap(ts) {
      const wrap = document.getElementById('hourlyStudyHeatmapContainer');
      if (!wrap) return;
      const hourlyPoints = ts?.timeseries?.hourly || ts?.hourly || [];
      const hours = Array.from({ length: 24 }, (_, i) => {
        const prefix = String(i).padStart(2, '0') + ':';
        const found = hourlyPoints.find(p => p.hour === i || (p.hour_label && String(p.hour_label).startsWith(prefix)));
        return { hour: i, count: found ? (Number(found.sessions ?? found.count) || 0) : 0 };
      });
      const max = Math.max(...hours.map(h => h.count), 1);
      const peakHour = hours.reduce((best, h) => h.count > best.count ? h : best, hours[0]);

      wrap.innerHTML =
        '<div style="display:grid; grid-template-columns:repeat(24, 1fr); gap:3px; align-items:flex-end; height:120px; padding-bottom:1.5rem; position:relative;">' +
          hours.map(h => {
            const heightPct = h.count > 0 ? Math.max(12, Math.round((h.count / max) * 100)) : 6;
            const isPeak = h.hour >= 20 && h.hour <= 23;
            const barColor = h.count > 0 ? (isPeak ? 'var(--accent)' : 'var(--info)') : 'var(--surface-elevated)';
            const label = h.hour === 0 ? '12A' : (h.hour === 12 ? '12P' : (h.hour > 12 ? (h.hour - 12) + 'P' : h.hour + 'A'));
            return '<div style="display:flex; flex-direction:column; align-items:center; height:100%; justify-content:flex-end;" title="' + label + ': ' + h.count + ' sessions">' +
              '<div style="width:100%; height:' + heightPct + '%; background:' + barColor + '; border-radius:3px 3px 0 0; min-height:4px;"></div>' +
              '<span style="position:absolute; bottom:0; font-size:0.6rem; color:var(--ink-muted); font-family:var(--font-mono);">' + (h.hour % 3 === 0 ? label : '') + '</span>' +
            '</div>';
          }).join('') +
        '</div>' +
        '<div style="display:flex; justify-content:space-between; font-size:0.72rem; color:var(--ink-muted); border-top:1px solid var(--border); padding-top:0.4rem;">' +
          '<span>Night Study Window: <strong>8:00 PM - 11:59 PM</strong></span>' +
          '<span>Recorded Peak: <strong>' + peakHour.hour + ':00 (' + peakHour.count + ')</strong></span>' +
        '</div>';
    }

    function renderDegreeMarketShare(leaderboard) {
      const wrap = document.getElementById('degreeMarketShareContainer');
      if (!wrap) return;
      const rows = Array.isArray(leaderboard) ? leaderboard : [];
      const tiers = { FYUG: 0, UG: 0, PG: 0 };
      rows.forEach(r => {
        const p = String(r.programme || '').toUpperCase();
        const cnt = Number(r.session_count) || 0;
        if (/\b(FYUG|4YR|HONOURS)\b/.test(p) || p.includes('FYUG')) tiers.FYUG += cnt;
        else if (/^(MA|MSC|MCOM|MCA|MBA)/.test(p) || p.includes('PG')) tiers.PG += cnt;
        else tiers.UG += cnt;
      });
      const total = tiers.FYUG + tiers.UG + tiers.PG;
      if (!total) {
        wrap.innerHTML = '<p style="color:var(--ink-muted); font-size:0.8rem;">No programme-tagged sessions recorded yet for tier breakdown.</p>';
        return;
      }
      const items = [
        { name: 'FYUG (4-Year Honours)', count: tiers.FYUG, color: 'var(--accent)' },
        { name: 'UG (BA / BSc / BCom / BCA / BBA)', count: tiers.UG, color: 'var(--info)' },
        { name: 'PG (MA / MSc / MCom)', count: tiers.PG, color: 'var(--warning)' }
      ];
      wrap.innerHTML = items.map(it => {
        const pct = Math.round((it.count / total) * 100);
        return '<div class="bar-row">' +
          '<div class="bar-info"><span>' + escapeHtml(it.name) + '</span><strong style="font-family:var(--font-mono);">' + pct + '% (' + it.count + ')</strong></div>' +
          '<div class="bar-track"><div class="bar-fill" style="width:' + pct + '%; background:' + it.color + ';"></div></div>' +
        '</div>';
      }).join('');
    }

    function renderMonetization(monData) {
      const m = monData?.monetization || {};
      setElText('kpiModalImpressions', m.impressions ?? 0);
      setElText('kpiConversionRate', (m.conversion_rate ?? 0) + '%');
      setElText('kpiGrossIntent', 'Rs. ' + (m.gross_intent_inr ?? 0));

      const chipWrap = document.getElementById('chipDistributionContainer');
      if (chipWrap) {
        const chips = m.chip_breakdown || {};
        const total = Object.values(chips).reduce((s, n) => s + (Number(n) || 0), 0) || 1;
        chipWrap.innerHTML = Object.entries(chips).map(([amt, cnt]) => {
          const pct = Math.round(((Number(cnt) || 0) / total) * 100);
          return '<div class="bar-row">' +
            '<div class="bar-info"><span>Rs. ' + escapeHtml(amt) + '</span><span style="font-family:var(--font-mono);">' + (cnt || 0) + ' (' + pct + '%)</span></div>' +
            '<div class="bar-track"><div class="bar-fill" style="width:' + pct + '%;"></div></div>' +
          '</div>';
        }).join('') || '<p style="color:var(--ink-muted);">No chip events yet.</p>';
      }

      const chanWrap = document.getElementById('channelDistributionContainer');
      if (chanWrap) {
        const ch = m.channel_breakdown || {};
        const rows = [
          ['UPI App Deep-Link Taps', ch.upi_tap || 0],
          ['VPA Copy Taps', ch.vpa_copy || 0],
          ['QR Card Downloads', ch.qr_download || 0],
          ['QR Reveals', ch.qr_view || 0]
        ];
        const max = Math.max(...rows.map(r => r[1]), 1);
        chanWrap.innerHTML = rows.map(([label, val]) =>
          '<div class="bar-row">' +
            '<div class="bar-info"><span>' + escapeHtml(label) + '</span><strong style="font-family:var(--font-mono);">' + val + '</strong></div>' +
            '<div class="bar-track"><div class="bar-fill" style="width:' + Math.round((val / max) * 100) + '%; background:var(--info);"></div></div>' +
          '</div>'
        ).join('');
      }
    }

    function renderProgrammeSponsorship(lbData) {
      const body = document.getElementById('programmeSponsorshipTableBody');
      if (!body) return;
      const rows = lbData?.leaderboard || [];
      renderDegreeMarketShare(rows);
      if (!rows.length) {
        body.innerHTML = '<tr><td colspan="6" style="color:var(--ink-muted);">No programme demand recorded yet.</td></tr>';
        return;
      }
      body.innerHTML = rows.map(r => {
        const sessions = Number(r.session_count) || 0;
        const dwellHrs = (((Number(r.avg_dwell_sec) || 0) * sessions) / 3600).toFixed(1);
        const dl = Number(r.download_count) || 0;
        const valInr = Math.round(sessions * 18 + dl * 25);
        return '<tr>' +
          '<td><code>' + escapeHtml(r.programme) + '</code></td>' +
          '<td>' + escapeHtml(r.programme) + '</td>' +
          '<td>' + sessions + '</td>' +
          '<td>' + dwellHrs + ' h</td>' +
          '<td>' + dl + '</td>' +
          '<td><strong>Rs. ' + valInr.toLocaleString('en-IN') + '</strong></td>' +
        '</tr>';
      }).join('');
    }

    function renderUiAttention(attData) {
      const tbody = document.getElementById('uiAttentionTableBody');
      const ign = document.getElementById('ignoredElementsContainer');
      const ui = attData?.ui_attention || {};
      const tops = ui.top_clicked_elements || [];
      if (tbody) {
        tbody.innerHTML = tops.length ? tops.map(el =>
          '<tr>' +
            '<td><strong>' + escapeHtml(el.text || el.selector) + '</strong><br><code style="font-size:0.7rem;color:var(--ink-muted);">' + escapeHtml(el.selector) + '</code></td>' +
            '<td><span class="badge">' + escapeHtml(el.zone || 'content') + '</span></td>' +
            '<td style="font-family:var(--font-mono);">' + (el.clicks || 0) + '</td>' +
            '<td style="font-family:var(--font-mono);">' + (el.avg_x_pct ?? 50) + '%, ' + (el.avg_y_pct ?? 50) + '%</td>' +
          '</tr>'
        ).join('') : '<tr><td colspan="4" style="color:var(--ink-muted);">No click attention captured yet.</td></tr>';
      }
      if (ign) {
        const lows = ui.low_engagement_elements || [];
        const deads = ui.dead_clicks_sample || [];
        const cards = [];
        if (deads.length) {
          cards.push('<div class="panel" style="padding:0.75rem;"><span class="badge badge-warning">Dead Clicks (' + deads.length + ')</span><p style="font-size:0.78rem; margin-top:0.4rem;">Latest inert target: <code>' + escapeHtml(deads[0].element) + '</code> ("' + escapeHtml(deads[0].text) + '")</p></div>');
        }
        lows.slice(0, 3).forEach(el => {
          cards.push('<div class="panel" style="padding:0.75rem;"><strong>' + escapeHtml(el.text || el.selector) + '</strong><p style="font-size:0.75rem; color:var(--ink-muted);">Only ' + el.clicks + ' click(s) in zone <code>' + escapeHtml(el.zone) + '</code></p></div>');
        });
        ign.innerHTML = cards.join('') || '<p style="color:var(--ink-muted); font-size:0.8rem;">No dead clicks or ignored hotspots detected.</p>';
      }
    }

    function renderMonetizationHeuristics(heurData) {
      const wrap = document.getElementById('monetizationHeuristicsContainer');
      if (!wrap) return;
      const items = heurData?.ui_heuristics || [];
      wrap.innerHTML = items.length ? items.map(h =>
        '<div class="possibility-card">' +
          '<div style="display:flex; justify-content:space-between; align-items:center;"><span class="badge badge-accent">' + escapeHtml(h.target || h.impact || 'Heuristic') + '</span></div>' +
          '<strong>' + escapeHtml(h.headline || '') + '</strong>' +
          '<p style="font-size:0.78rem; color:var(--ink-muted);">' + escapeHtml(h.evidence || '') + '</p>' +
          '<p style="font-size:0.78rem;"><strong>Next:</strong> ' + escapeHtml(h.recommendation || '') + '</p>' +
        '</div>'
      ).join('') : '<p style="color:var(--ink-muted);">No heuristic notes generated yet.</p>';
    }

    function renderSearchClustering(clusterData) {
      const wrap = document.getElementById('searchClusterContainer');
      if (!wrap) return;
      const clusters = clusterData?.clustering?.clusters || {};
      const entries = Object.entries(clusters);
      wrap.innerHTML = entries.length ? entries.map(([key, c]) =>
        '<div class="possibility-card">' +
          '<div style="display:flex; justify-content:space-between;"><strong>' + escapeHtml(key.replace(/_/g, ' ').toUpperCase()) + '</strong><span class="badge badge-warning">' + (c.total_hits || 0) + ' hits</span></div>' +
          '<p style="font-size:0.78rem; color:var(--ink-muted);">' + (c.count || 0) + ' unique unmet queries</p>' +
          '<p style="font-size:0.76rem;">' + escapeHtml(c.recommendation || '') + '</p>' +
        '</div>'
      ).join('') : '<p style="color:var(--ink-muted);">No search clusters available.</p>';
    }

    function renderZeroSearches(rows) {
      lastZeroSearches = Array.isArray(rows) ? rows : [];
      const filterVal = (document.getElementById('zeroSearchFilter')?.value || '').trim().toLowerCase();
      const body = document.getElementById('zeroSearchTableBody');
      if (!body) return;
      const filtered = filterVal
        ? lastZeroSearches.filter(r => String(r.query || '').toLowerCase().includes(filterVal) || String(r.category || '').toLowerCase().includes(filterVal))
        : lastZeroSearches;
      body.innerHTML = filtered.length ? filtered.map(r =>
        '<tr>' +
          '<td><strong>' + escapeHtml(r.query) + '</strong></td>' +
          '<td><span class="badge">' + escapeHtml(r.category || 'All') + '</span></td>' +
          '<td style="font-family:var(--font-mono);">' + (r.hit_count || 1) + '</td>' +
          '<td>' + escapeHtml(formatEventTime(r.last_searched)) + '</td>' +
        '</tr>'
      ).join('') : '<tr><td colspan="4" style="color:var(--ink-muted);">No matching unmet searches.</td></tr>';
    }

    function renderFrictionIndex(ov) {
      const fi = ov?.friction_index || {};
      const badge = document.getElementById('frictionScoreBadge');
      const wrap = document.getElementById('frictionSummaryContainer');
      if (badge) {
        const status = fi.status || 'LOW';
        badge.textContent = 'Score: ' + (fi.score ?? 0) + ' (' + status + ')';
        badge.className = 'badge ' + (status === 'ELEVATED' ? 'badge-danger' : (status === 'MODERATE' ? 'badge-warning' : 'badge-success'));
      }
      if (wrap) {
        wrap.innerHTML =
          '<div class="panel" style="padding:0.85rem;"><div style="font-size:0.74rem;color:var(--ink-muted);">Rage Clicks (x3.0)</div><div style="font-size:1.4rem;font-weight:800;color:var(--danger);">' + (fi.rages || 0) + '</div></div>' +
          '<div class="panel" style="padding:0.85rem;"><div style="font-size:0.74rem;color:var(--ink-muted);">Dead Clicks (x1.5)</div><div style="font-size:1.4rem;font-weight:800;color:var(--warning);">' + (fi.deads || 0) + '</div></div>' +
          '<div class="panel" style="padding:0.85rem;"><div style="font-size:0.74rem;color:var(--ink-muted);">JS / Runtime Errors (x5.0)</div><div style="font-size:1.4rem;font-weight:800;color:var(--info);">' + (fi.errors || 0) + '</div></div>';
      }
    }

    function renderRageClicks(rows) {
      lastRageClicks = Array.isArray(rows) ? rows : [];
      const q = (document.getElementById('rageClickFilter')?.value || '').trim().toLowerCase();
      const body = document.getElementById('rageClickTableBody');
      if (!body) return;
      const filtered = q
        ? lastRageClicks.filter(r =>
            String(r.element_selector || '').toLowerCase().includes(q) ||
            String(r.text_sample || '').toLowerCase().includes(q)
          )
        : lastRageClicks;
      body.innerHTML = filtered.length ? filtered.map(r =>
        '<tr>' +
          '<td><code>' + escapeHtml(r.element_selector || 'unknown') + '</code></td>' +
          '<td>' + escapeHtml(r.text_sample || '—') + '</td>' +
          '<td style="font-family:var(--font-mono);">' + (r.rage_count || 1) + '</td>' +
          '<td>' + escapeHtml(formatEventTime(r.last_rage)) + '</td>' +
        '</tr>'
      ).join('') : '<tr><td colspan="4" style="color:var(--ink-muted);">No rage taps matching filter.</td></tr>';
    }

    function renderGeo(geoRows) {
      const wrap = document.getElementById('geoBars');
      if (!wrap) return;
      const rows = Array.isArray(geoRows) ? geoRows : [];
      const max = Math.max(...rows.map(r => Number(r.count) || 0), 1);
      wrap.innerHTML = rows.length ? rows.map(r => {
        const label = [r.city, r.region].filter(Boolean).join(', ') || 'Unknown / Local';
        const pct = Math.round(((Number(r.count) || 0) / max) * 100);
        return '<div class="bar-row">' +
          '<div class="bar-info"><span>' + escapeHtml(label) + '</span><strong style="font-family:var(--font-mono);">' + (r.count || 0) + '</strong></div>' +
          '<div class="bar-track"><div class="bar-fill" style="width:' + pct + '%;"></div></div>' +
        '</div>';
      }).join('') : '<p style="color:var(--ink-muted);">No geo telemetry available yet.</p>';
    }

    function renderHeatMatrix(rows) {
      const wrap = document.getElementById('heatmatrixContainer');
      if (!wrap) return;
      const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const blocks = ['Morning', 'Afternoon', 'Evening', 'Night'];
      const map = new Map();
      let max = 1;
      (rows || []).forEach(r => {
        const k = r.day_of_week + '|' + r.time_block;
        const v = Number(r.session_count) || 0;
        if (v > max) max = v;
        map.set(k, v);
      });
      wrap.innerHTML =
        '<table class="data-table"><thead><tr><th>Day</th>' + blocks.map(b => '<th>' + b + '</th>').join('') + '</tr></thead><tbody>' +
        days.map((d, di) =>
          '<tr><td><strong>' + d + '</strong></td>' +
          blocks.map(b => {
            const c = map.get(di + '|' + b) || 0;
            const alpha = c > 0 ? Math.max(0.18, c / max).toFixed(2) : '0.04';
            return '<td style="text-align:center; font-family:var(--font-mono); background:rgba(14, 86, 72, ' + alpha + ');">' + c + '</td>';
          }).join('') +
          '</tr>'
        ).join('') +
        '</tbody></table>';
    }

    function renderPossibilities(items) {
      const wrap = document.getElementById('possibilitiesContainer');
      if (!wrap) return;
      const list = Array.isArray(items) ? items : [];
      wrap.innerHTML = list.length ? list.map((p, idx) =>
        '<div class="possibility-card" data-poss-idx="' + idx + '">' +
          '<div style="display:flex; justify-content:space-between; align-items:center;"><span class="badge ' + (p.severity === 'HIGH' ? 'badge-danger' : 'badge-warning') + '">' + escapeHtml(p.severity || 'INFO') + '</span><span style="font-size:0.72rem;color:var(--ink-muted);">' + escapeHtml(p.category || '') + '</span></div>' +
          '<strong>' + escapeHtml(p.target || 'System') + '</strong>' +
          '<p style="font-size:0.78rem; color:var(--ink-muted);">' + escapeHtml(p.evidence || '') + '</p>' +
          '<p style="font-size:0.78rem;">' + escapeHtml(p.recommendation || '') + '</p>' +
        '</div>'
      ).join('') : '<p style="color:var(--ink-muted);">No pending heuristic recommendations right now.</p>';
      wrap.querySelectorAll('[data-poss-idx]').forEach(card => {
        card.addEventListener('click', () => {
          const item = list[Number(card.getAttribute('data-poss-idx'))];
          if (!item) return;
          openDrilldown(
            item.category || 'Heuristic Recommendation',
            item.target || '',
            '<p style="margin-bottom:0.8rem;"><strong>Evidence:</strong> ' + escapeHtml(item.evidence) + '</p>' +
            '<p style="margin-bottom:0.8rem;"><strong>Recommendation:</strong> ' + escapeHtml(item.recommendation) + '</p>' +
            '<p><strong>Expected Impact:</strong> ' + escapeHtml(item.potential_gain) + '</p>'
          );
        });
      });
    }

    function renderRecentEvents(events) {
      lastRecentEvents = Array.isArray(events) ? events : [];
      const wrap = document.getElementById('activityFeed');
      if (!wrap) return;
      const q = (document.getElementById('eventsFilterInput')?.value || '').trim().toLowerCase();
      const filtered = q
        ? lastRecentEvents.filter(e =>
            String(e.event_type || '').toLowerCase().includes(q) ||
            String(e.page_url || '').toLowerCase().includes(q) ||
            String(e.selector || '').toLowerCase().includes(q) ||
            String(e.text_snippet || '').toLowerCase().includes(q) ||
            String(e.details_json || '').toLowerCase().includes(q)
          )
        : lastRecentEvents;

      if (!filtered.length) {
        wrap.innerHTML = '<div style="color:var(--ink-muted); padding:1rem;">No telemetry events matching filter.</div>';
        return;
      }

      wrap.innerHTML =
        '<table class="data-table"><thead><tr><th>Time</th><th>Event</th><th>Page / Context</th><th>Details</th></tr></thead><tbody>' +
        filtered.slice(0, 120).map(e =>
          '<tr>' +
            '<td style="white-space:nowrap; font-size:0.74rem;">' + escapeHtml(formatEventTime(e.created_at)) + '</td>' +
            '<td><span class="badge">' + escapeHtml(e.event_type) + '</span></td>' +
            '<td><code>' + escapeHtml(e.page_url || '/') + '</code>' + (e.selector ? ' <small style="color:var(--ink-muted);">' + escapeHtml(e.selector) + '</small>' : '') + '</td>' +
            '<td style="max-width:340px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-family:var(--font-mono); font-size:0.72rem;">' + escapeHtml(e.details_json || e.text_snippet || '—') + '</td>' +
          '</tr>'
        ).join('') +
        '</tbody></table>';
    }

    function renderFeedbackTab(fbData) {
      const fb = fbData?.feedback || {};
      const sum = fb.summary || {};
      const items = fb.items || [];
      lastFeedbackItems = items;

      const sumWrap = document.getElementById('feedbackSummaryContainer');
      if (sumWrap) {
        sumWrap.innerHTML =
          '<div class="panel" style="padding:0.85rem;"><div style="font-size:0.74rem;color:var(--ink-muted);">Total Submissions</div><div style="font-size:1.4rem;font-weight:800;">' + (sum.total || 0) + '</div></div>' +
          '<div class="panel" style="padding:0.85rem;"><div style="font-size:0.74rem;color:var(--ink-muted);">Unread (New)</div><div style="font-size:1.4rem;font-weight:800;color:var(--warning);">' + (sum.unread_count || 0) + '</div></div>' +
          '<div class="panel" style="padding:0.85rem;"><div style="font-size:0.74rem;color:var(--ink-muted);">App Feedback</div><div style="font-size:1.4rem;font-weight:800;color:var(--info);">' + (sum.app_feedback || 0) + '</div></div>' +
          '<div class="panel" style="padding:0.85rem;"><div style="font-size:0.74rem;color:var(--ink-muted);">Document Issues</div><div style="font-size:1.4rem;font-weight:800;color:var(--danger);">' + (sum.doc_issues || 0) + '</div></div>';
      }

      const tbody = document.getElementById('feedbackTableBody');
      if (!tbody) return;
      if (!items.length) {
        tbody.innerHTML = '<tr><td colspan="6" style="color:var(--ink-muted);">No feedback submissions yet.</td></tr>';
        return;
      }

      tbody.innerHTML = items.map((item, idx) => {
        const badgeCls = item.status === 'fixed' ? 'badge-success' : (item.status === 'reviewed' ? 'badge-info' : 'badge-warning');
        return '<tr>' +
          '<td style="white-space:nowrap; font-size:0.74rem;">' + escapeHtml(formatEventTime(item.created_at)) + '</td>' +
          '<td><span class="badge">' + escapeHtml(item.kind) + '</span><br><small style="color:var(--ink-muted);">' + escapeHtml(item.category || 'general') + (item.sentiment ? ' · ' + escapeHtml(item.sentiment) : '') + '</small></td>' +
          '<td>' + escapeHtml(item.message) + (item.doc_title ? '<br><small style="color:var(--ink-muted);">Doc: ' + escapeHtml(item.doc_title) + ' (' + escapeHtml(item.doc_spec || '') + ')</small>' : '') + '</td>' +
          '<td>' + escapeHtml(item.contact || '—') + '</td>' +
          '<td><span class="badge ' + badgeCls + '">' + escapeHtml(item.status || 'new') + '</span></td>' +
          '<td style="white-space:nowrap; display:flex; gap:4px; flex-wrap:wrap;">' +
            '<button type="button" class="btn" data-fb-diag="' + idx + '">Diagnostics</button>' +
            '<button type="button" class="btn" data-fb-status="reviewed" data-fb-id="' + item.id + '">Review</button>' +
            '<button type="button" class="btn btn-accent" data-fb-status="fixed" data-fb-id="' + item.id + '">Fixed</button>' +
          '</td>' +
        '</tr>';
      }).join('');

      tbody.querySelectorAll('[data-fb-diag]').forEach(btn => {
        btn.addEventListener('click', () => {
          const item = lastFeedbackItems[Number(btn.getAttribute('data-fb-diag'))];
          if (!item) return;
          let diagText = item.diagnostics_json || '{}';
          try { diagText = JSON.stringify(JSON.parse(diagText), null, 2); } catch (_) {}
          openDrilldown(
            'Feedback Diagnostics #' + item.id,
            (item.category || 'general') + ' · ' + formatEventTime(item.created_at),
            '<p style="margin-bottom:0.75rem;">' + escapeHtml(item.message) + '</p>' +
            '<pre style="background:var(--surface-elevated); padding:0.85rem; border-radius:8px; overflow:auto; max-height:320px; font-family:var(--font-mono); font-size:0.75rem;">' + escapeHtml(diagText) + '</pre>'
          );
        });
      });

      tbody.querySelectorAll('[data-fb-status]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const id = Number(btn.getAttribute('data-fb-id'));
          const status = btn.getAttribute('data-fb-status');
          try {
            await fetchApi('feedback_status', '', { method: 'POST', body: { id, status }, skipCache: true });
            showToast('Feedback #' + id + ' marked ' + status);
            queryClientCache.clear();
            loadTabData('tabFeedback');
          } catch (err) {
            showToast('Update failed: ' + err.message);
          }
        });
      });
    }

    function renderPerfTab(perfData) {
      const p = perfData?.reader_perf || {};
      const metricsWrap = document.getElementById('perfMetricsContainer');
      if (metricsWrap) {
        const vitals = p.vitals || {};
        metricsWrap.innerHTML =
          '<div class="panel" style="padding:0.85rem;"><div style="font-size:0.74rem;color:var(--ink-muted);">PDF First-Page p50 / p95</div><div style="font-size:1.3rem;font-weight:800;">' + (p.first_page_p50_ms || 0) + ' / ' + (p.first_page_p95_ms || 0) + ' ms</div></div>' +
          '<div class="panel" style="padding:0.85rem;"><div style="font-size:0.74rem;color:var(--ink-muted);">Reader Loads / Zooms / Searches</div><div style="font-size:1.3rem;font-weight:800;">' + (p.loads || 0) + ' / ' + (p.zoom_events || 0) + ' / ' + (p.pdf_searches || 0) + '</div></div>' +
          '<div class="panel" style="padding:0.85rem;"><div style="font-size:0.74rem;color:var(--ink-muted);">Avg LCP / FCP</div><div style="font-size:1.3rem;font-weight:800;">' + (vitals.lcp_ms || 0) + ' / ' + (vitals.fcp_ms || 0) + ' ms</div></div>' +
          '<div class="panel" style="padding:0.85rem;"><div style="font-size:0.74rem;color:var(--ink-muted);">Cumulative Layout Shift (CLS)</div><div style="font-size:1.3rem;font-weight:800;">' + (vitals.cls ?? 0) + '</div></div>';
      }

      const srcWrap = document.getElementById('perfSourcesContainer');
      if (srcWrap) {
        const sources = p.sources || {};
        const total = Object.values(sources).reduce((s, n) => s + (Number(n) || 0), 0) || 1;
        srcWrap.innerHTML = Object.entries(sources).map(([k, v]) => {
          const pct = Math.round(((Number(v) || 0) / total) * 100);
          return '<div class="bar-row">' +
            '<div class="bar-info"><span>Source: <strong>' + escapeHtml(k) + '</strong></span><span style="font-family:var(--font-mono);">' + (v || 0) + ' (' + pct + '%)</span></div>' +
            '<div class="bar-track"><div class="bar-fill" style="width:' + pct + '%;"></div></div>' +
          '</div>';
        }).join('');
      }

      const errBody = document.getElementById('perfErrorsTableBody');
      if (errBody) {
        const errs = p.errors || [];
        lastPerfErrors = errs;
        if (!errs.length) {
          errBody.innerHTML = '<tr><td colspan="4" style="color:var(--ink-muted);">Zero runtime or reader errors recorded.</td></tr>';
          return;
        }
        errBody.innerHTML = errs.map((er, idx) =>
          '<tr data-err-idx="' + idx + '" style="cursor:pointer;">' +
            '<td style="white-space:nowrap; font-size:0.74rem;">' + escapeHtml(formatEventTime(er.created_at)) + '</td>' +
            '<td><span class="badge badge-danger">' + escapeHtml(er.event_type) + '</span></td>' +
            '<td><code>' + escapeHtml(er.page_url || '/') + '</code></td>' +
            '<td>' + escapeHtml(er.details?.msg || er.details?.reason || er.details_json || 'Unknown error') + '</td>' +
          '</tr>'
        ).join('');
        errBody.querySelectorAll('[data-err-idx]').forEach(row => {
          row.addEventListener('click', () => {
            const er = lastPerfErrors[Number(row.getAttribute('data-err-idx'))];
            if (!er) return;
            openDrilldown(
              'Error Detail: ' + er.event_type,
              (er.page_url || '/') + ' · ' + formatEventTime(er.created_at),
              '<pre style="background:var(--surface-elevated); padding:0.85rem; border-radius:8px; overflow:auto; max-height:360px; font-family:var(--font-mono); font-size:0.75rem;">' +
                escapeHtml(JSON.stringify(er.details || er, null, 2)) +
              '</pre>'
            );
          });
        });
      }
    }

    async function loadTabData(tabId) {
      const tf = '&timeframe=' + encodeURIComponent(currentPeriod) + '&period=' + encodeURIComponent(currentPeriod);
      try {
        if (tabId === 'tabPulse') {
          const [ts, dev, fn, lb] = await Promise.all([
            fetchApi('timeseries', tf),
            fetchApi('devices', tf),
            fetchApi('funnel', tf),
            fetchApi('programme_leaderboard')
          ]);
          renderTimeSeriesChart(ts);
          renderHourlyStudyHeatmap(ts);
          renderDeviceDonut(dev);
          renderFunnel(fn);
          renderDegreeMarketShare(lb?.leaderboard || []);
        } else if (tabId === 'tabMonetization') {
          const [mon, lb, att, heur] = await Promise.all([
            fetchApi('monetization'),
            fetchApi('programme_leaderboard'),
            fetchApi('ui_attention'),
            fetchApi('ui_heuristics')
          ]);
          renderMonetization(mon);
          renderProgrammeSponsorship(lb);
          renderUiAttention(att);
          renderMonetizationHeuristics(heur);
        } else if (tabId === 'tabSearches') {
          const [zs, cl] = await Promise.all([fetchApi('zero_searches'), fetchApi('search_clustering')]);
          renderSearchClustering(cl);
          renderZeroSearches(zs?.zero_searches || []);
        } else if (tabId === 'tabFriction') {
          const fr = await fetchApi('frictions');
          renderFrictionIndex(lastOverviewData?.overview || {});
          renderRageClicks(fr?.rage_clicks || []);
        } else if (tabId === 'tabFeedback') {
          const fb = await fetchApi('feedback', '&kind=' + encodeURIComponent(activeFeedbackKind), { skipCache: true });
          renderFeedbackTab(fb);
        } else if (tabId === 'tabPerf') {
          const pf = await fetchApi('reader_perf', tf);
          renderPerfTab(pf);
        } else if (tabId === 'tabGeo') {
          const [geo, hm] = await Promise.all([fetchApi('geo', tf), fetchApi('heatmatrix', tf)]);
          renderGeo(geo?.geo || []);
          renderHeatMatrix(hm?.heatmatrix || []);
        } else if (tabId === 'tabRadar') {
          const ps = await fetchApi('possibilities');
          renderPossibilities(ps?.possibilities || []);
        } else if (tabId === 'tabEvents') {
          const ev = await fetchApi('recent_events', tf);
          renderRecentEvents(ev?.events || []);
        }
      } catch (err) {
        console.warn('[Dashboard Tab Error]', tabId, err);
      }
    }

    async function loadAllData(forceFresh = false) {
      if (forceFresh) queryClientCache.clear();
      const tf = '&timeframe=' + encodeURIComponent(currentPeriod) + '&period=' + encodeURIComponent(currentPeriod);
      try {
        const [ov, rt, comp] = await Promise.all([
          fetchApi('overview', tf),
          fetchApi('realtime', '', { skipCache: true }),
          fetchApi('comparison', '&period=' + encodeURIComponent(currentPeriod === 'all' ? '30d' : currentPeriod))
        ]);
        renderOverview(ov);
        renderRealtime(rt);
        renderDeltas(comp);
        await loadTabData(activeTab);
        if (lastUpdatedTimestamp) {
          lastUpdatedTimestamp.textContent = 'Updated ' + new Date().toLocaleTimeString('en-IN');
        }
      } catch (err) {
        console.warn('[Dashboard Sync Error]', err);
      }
    }

    async function runExport(format, filename, actionType) {
      try {
        const url = getApiBase() + '/api/analytics/query?action=export&format=' + encodeURIComponent(format);
        const res = await fetch(url, {
          headers: { 'Authorization': 'Bearer ' + currentToken }
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const text = await res.text();
        if (actionType === 'copy') {
          await navigator.clipboard.writeText(text);
          showToast('AI Optimization Brief copied to clipboard');
          return;
        }
        const blob = new Blob([text], { type: format === 'json' ? 'application/json' : 'text/plain;charset=utf-8' });
        const href = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = href;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(href), 2000);
        showToast('Downloaded ' + filename);
      } catch (err) {
        showToast('Export failed: ' + err.message);
      }
    }

    // Event bindings
    saveTokenBtn?.addEventListener('click', () => {
      currentToken = (adminTokenInput?.value || '').trim();
      localStorage.setItem('sgou_admin_token', currentToken);
      loadAllData(true);
    });
    adminTokenInput?.addEventListener('keydown', e => {
      if (e.key === 'Enter') saveTokenBtn?.click();
    });
    refreshBtn?.addEventListener('click', () => {
      loadAllData(true);
      showToast('Telemetry refreshed');
    });

    document.querySelectorAll('.ds-btn[data-period]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.ds-btn[data-period]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        currentPeriod = btn.getAttribute('data-period') || 'today';
        loadAllData(true);
      });
    });

    document.querySelectorAll('.p-tab[data-tab]').forEach(tabBtn => {
      tabBtn.addEventListener('click', () => {
        document.querySelectorAll('.p-tab[data-tab]').forEach(b => {
          b.classList.remove('active');
          b.setAttribute('aria-selected', 'false');
        });
        document.querySelectorAll('.perspective-panel').forEach(p => p.classList.remove('active'));
        tabBtn.classList.add('active');
        tabBtn.setAttribute('aria-selected', 'true');
        activeTab = tabBtn.getAttribute('data-tab') || 'tabPulse';
        document.getElementById(activeTab)?.classList.add('active');
        loadTabData(activeTab);
      });
    });

    document.querySelectorAll('[data-fb-kind]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-fb-kind]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        activeFeedbackKind = btn.getAttribute('data-fb-kind') || 'all';
        loadTabData('tabFeedback');
      });
    });

    document.getElementById('zeroSearchFilter')?.addEventListener('input', () => renderZeroSearches(lastZeroSearches));
    document.getElementById('rageClickFilter')?.addEventListener('input', () => renderRageClicks(lastRageClicks));
    document.getElementById('eventsFilterInput')?.addEventListener('input', () => renderRecentEvents(lastRecentEvents));

    document.getElementById('btnExportJson')?.addEventListener('click', () => runExport('json', 'sgou-analytics.json', 'download'));
    document.getElementById('btnExportCsv')?.addEventListener('click', () => runExport('csv', 'sgou-analytics.csv', 'download'));
    document.getElementById('btnCopyAiPrompt')?.addEventListener('click', () => runExport('ai_prompt', 'sgou-ai-brief.md', 'copy'));
    document.getElementById('btnDownloadAiPrompt')?.addEventListener('click', () => runExport('ai_prompt', 'sgou-ai-brief.md', 'download'));

    document.getElementById('cardTotalSessions')?.addEventListener('click', () => {
      const ov = lastOverviewData?.overview || {};
      const devHtml = (lastDeviceData || []).map(d => '<li><strong>' + escapeHtml(d.device_type) + ':</strong> ' + (d.count || 0) + ' sessions</li>').join('');
      openDrilldown(
        'Total Student Sessions — Breakdown',
        'Session distribution and device mix',
        '<p><strong>Total:</strong> ' + (ov.total_sessions || 0) + ' · <strong>Today:</strong> ' + (ov.today_sessions || 0) + '</p>' +
        '<ul style="padding-left:1.2rem; margin-top:0.75rem; line-height:1.7;">' + (devHtml || '<li>No device breakdown recorded</li>') + '</ul>'
      );
    });
    document.getElementById('cardZeroSearches')?.addEventListener('click', () => {
      document.querySelector('.p-tab[data-tab="tabSearches"]')?.click();
    });

    // Polling lifecycle (paused when hidden)
    function startPolling() {
      if (pollTimer) clearInterval(pollTimer);
      pollTimer = setInterval(() => {
        if (!document.hidden && currentToken) {
          fetchApi('realtime', '', { skipCache: true }).then(renderRealtime).catch(() => {});
        }
      }, POLL_INTERVAL_MS);
    }
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && currentToken) {
        fetchApi('realtime', '', { skipCache: true }).then(renderRealtime).catch(() => {});
      }
    });

    renderDataSourceToggle();
    updateHealthDiagnostics();
    startPolling();
    if (currentToken) {
      loadAllData(true);
    } else if (authStatusBadge) {
      authStatusBadge.innerHTML = '<span class="badge badge-warning">Enter Admin Secret Token to authenticate</span>';
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
