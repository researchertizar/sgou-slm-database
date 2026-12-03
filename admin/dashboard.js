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
    let activeFeedbackStatus = 'all';
    let activeUserFilter = 'all';
    let pollIntervalMs = 30000;
    let pollTimer = null;

    let lastOverviewData = {};
    let lastDeviceData = [];
    let lastZeroSearches = [];
    let lastRageClicks = [];
    let lastRecentEvents = [];
    let lastFeedbackItems = [];
    let lastFeedbackSummary = {};
    let lastPerfErrors = [];
    let lastUsersList = [];
    let lastLatencyMs = 0;
    let cacheHits = 0;
    let cacheTotal = 0;
    let lastTriggerEl = null;

    const QUERY_CACHE_TTL_MS = 15000;
    const queryClientCache = new Map();

    // Header & Auth elements
    const dataSourceContainer = document.getElementById('dataSourceContainer');
    const authStatusBadge = document.getElementById('authStatusBadge');
    const lastUpdatedTimestamp = document.getElementById('lastUpdatedTimestamp');
    const adminTokenInput = document.getElementById('adminTokenInput');
    const saveTokenBtn = document.getElementById('saveTokenBtn');
    const clearTokenBtn = document.getElementById('clearTokenBtn');
    const themeToggleBtn = document.getElementById('themeToggleBtn');
    const refreshBtn = document.getElementById('refreshBtn');
    const resetDataBtn = document.getElementById('resetDataBtn');

    const exportDropdown = document.getElementById('exportDropdown');
    const exportBtn = document.getElementById('exportBtn');

    const selectAutoPulse = document.getElementById('selectAutoPulse');
    const btnRunDiagnostics = document.getElementById('btnRunDiagnostics');
    const cleanSlateBanner = document.getElementById('cleanSlateBanner');
    const btnDismissSlate = document.getElementById('btnDismissSlate');

    const healthEdgeLatency = document.getElementById('healthEdgeLatency');
    const healthCacheEfficiency = document.getElementById('healthCacheEfficiency');
    const healthD1Database = document.getElementById('healthD1Database');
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

    // Theme
    const savedTheme = localStorage.getItem('sgou_admin_theme') || 'dark';
    document.documentElement.setAttribute('data-theme', savedTheme === 'light' ? 'light' : 'dark');
    themeToggleBtn?.addEventListener('click', () => {
      const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      document.documentElement.setAttribute('data-theme', next);
      localStorage.setItem('sgou_admin_theme', next);
      showToast('Theme switched to ' + next);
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

    function setElText(id, val) {
      const el = document.getElementById(id);
      if (el) el.textContent = String(val);
    }

    function formatDuration(sec) {
      const s = Math.max(0, Math.round(Number(sec) || 0));
      if (s < 60) return s + 's';
      const m = Math.floor(s / 60);
      const rem = s % 60;
      return rem ? m + 'm ' + rem + 's' : m + 'm';
    }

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

    function showToast(msg) {
      if (!cockpitToast || !toastMsg) return;
      toastMsg.textContent = msg;
      cockpitToast.classList.add('show');
      clearTimeout(showToast._t);
      showToast._t = setTimeout(() => cockpitToast.classList.remove('show'), 2800);
    }

    function getApiBase() {
      return (isLocalHost && activeDataSource === 'local') ? window.location.origin : WORKER_URL;
    }

    function renderDataSourceToggle() {
      if (!dataSourceContainer || !isLocalHost) return;
      dataSourceContainer.innerHTML =
        '<div class="datasource-group" role="group" aria-label="Telemetry backend">' +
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
        healthEdgeLatency.textContent = lastLatencyMs > 0 ? 'API Latency: ' + lastLatencyMs + ' ms' : 'API Latency: —';
      }
      if (healthCacheEfficiency) {
        const pct = cacheTotal > 0 ? Math.round((cacheHits / cacheTotal) * 100) : 0;
        healthCacheEfficiency.textContent = cacheTotal > 0 ? 'Query Cache: ' + pct + '% (' + cacheHits + '/' + cacheTotal + ')' : 'Query Cache: 0%';
      }
      if (healthD1Database) {
        const ov = lastOverviewData?.overview || {};
        const totalEvts = ov.total_events ?? 0;
        const label = (isLocalHost && activeDataSource === 'local') ? 'SQLite' : 'Cloudflare D1';
        healthD1Database.textContent = label + ': ' + totalEvts + ' events';
      }
    }

    async function fetchApi(action, extraParams = '', opts = {}) {
      if (!currentToken) {
        if (authStatusBadge) {
          authStatusBadge.innerHTML = '<span class="badge badge-warning">Enter Admin Secret Token to connect</span>';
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
        if (authStatusBadge) authStatusBadge.innerHTML = '<span class="badge badge-danger">[401] Unauthorized — Check Token</span>';
        throw new Error('HTTP 401 Unauthorized');
      }
      if (res.status === 429) {
        if (authStatusBadge) authStatusBadge.innerHTML = '<span class="badge badge-danger">[429] Rate Limited</span>';
        throw new Error('HTTP 429 Rate Limited');
      }
      if (res.status >= 500) {
        const errData = await res.json().catch(() => ({}));
        const msg = errData.error || ('HTTP ' + res.status);
        if (authStatusBadge) authStatusBadge.innerHTML = '<span class="badge badge-danger">[' + res.status + '] ' + escapeHtml(msg) + '</span>';
        throw new Error(msg);
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || ('HTTP ' + res.status));
      }

      if (authStatusBadge) {
        const sourceLabel = (isLocalHost && activeDataSource === 'local') ? 'Local SQLite' : 'Cloudflare D1 Edge';
        authStatusBadge.innerHTML = '<span class="badge badge-success">Connected · ' + sourceLabel + '</span>';
      }

      if (!skipCache) {
        queryClientCache.set(cacheKey, { ts: Date.now(), data });
      }
      updateHealthDiagnostics();
      return data;
    }

    function openDrilldown(title, subtitle, bodyHtml, metaText = 'SGOU Intelligence Cockpit · v2.0.1') {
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

    // Overview + Realtime + Deltas
    function renderOverview(data) {
      lastOverviewData = data || {};
      const ov = data?.overview || {};
      setElText('kpiLiveSessions', ov.live_sessions ?? 0);
      setElText('kpiLiveUsersCard', ov.live_users ?? ov.live_sessions ?? 0);
      setElText('kpiActiveSessions', ov.active_sessions ?? 0);
      setElText('kpiTotalEventsCount', ov.total_events ?? 0);

      const retRate = ov.returning_rate_pct ?? (ov.total_users > 0 ? Math.round(((ov.returning_users || 0) / ov.total_users) * 100) : 0);
      setElText('kpiReturningUsers', retRate + '%');
      setElText('kpiReturningCount', ov.returning_users ?? 0);
      setElText('kpiTotalUsers', ov.total_users ?? 0);

      setElText('kpiTotalSessions', ov.total_sessions ?? 0);
      setElText('kpiPeriodSessions', ov.today_sessions ?? 0);
      setElText('kpiZeroSearches', ov.zero_searches_count ?? 0);
      setElText('kpiAvgDwell', formatDuration(ov.avg_dwell_seconds ?? 0));
      setElText('kpiReadsSummary', ov.total_reads ?? 0);
      setElText('kpiDownloadsSummary', ov.total_downloads ?? 0);

      // Tab counts
      setElText('tabUsersCount', ov.total_users ?? 0);
      setElText('tabZeroCount', ov.zero_searches_count ?? 0);
      setElText('tabRageCount', ov.rage_clicks_count ?? 0);
      const fbEl = document.getElementById('tabFeedbackCount');
      if (fbEl) {
        const unread = ov.feedback_unread ?? 0;
        fbEl.textContent = String(unread);
        fbEl.classList.toggle('alert', unread > 0);
      }
      const errEl = document.getElementById('tabErrorCount');
      if (errEl) {
        const errs = ov.friction_index?.errors ?? 0;
        errEl.textContent = String(errs);
        errEl.classList.toggle('alert', errs > 0);
      }

      if (cleanSlateBanner && !sessionStorage.getItem('sgou_slate_dismissed')) {
        cleanSlateBanner.style.display = (ov.total_sessions === 0 && ov.total_events === 0) ? 'flex' : 'none';
      }

      // Environment badges
      const envWrap = document.getElementById('environmentStatsContainer');
      if (envWrap) {
        const sess = Math.max(1, ov.total_sessions || 0);
        const pwaPct = ov.total_sessions ? Math.round(((ov.pwa_sessions || 0) / sess) * 100) : 0;
        envWrap.innerHTML =
          '<span class="badge badge-info">PWA Standalone: ' + (ov.pwa_sessions || 0) + ' (' + pwaPct + '%)</span>' +
          '<span class="badge">Dark Theme: ' + (ov.dark_theme_sessions || 0) + '</span>' +
          '<span class="badge">Light Theme: ' + (ov.light_theme_sessions || 0) + '</span>';
      }

      // Update download savings KPIs even before switching tabs
      const dls = ov.total_downloads || 0;
      setElText('cockpitTotalDownloadsCount', dls);
      setElText('cockpitTotalSavingsInr', '₹' + (dls * 280).toLocaleString('en-IN'));

      renderFrictionIndex(ov);
      updateHealthDiagnostics();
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
        ['deltaDownloads', metrics.downloads],
        ['deltaActive', metrics.sessions]
      ];
      map.forEach(([id, item]) => {
        const el = document.getElementById(id);
        if (!el || !item) return;
        if (item.comparable === false || item.delta_pct === null || item.delta_pct === undefined) {
          el.textContent = (item.current || 0) > 0 ? 'Baseline: new' : 'No prior data';
          el.className = 'kpi-delta';
          return;
        }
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
        wrap.innerHTML = '<p class="panel-sub" style="padding:1.5rem 0;">No daily session series recorded yet.</p>';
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
        '<svg viewBox="0 0 ' + w + ' ' + h + '" style="width:100%; height:165px; overflow:visible;">' +
          (area ? '<polygon points="' + area + '" fill="var(--accent-soft)" />' : '') +
          (pts.length > 1 ? '<polyline fill="none" stroke="var(--accent-ink)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" points="' + poly + '" />' : '') +
          pts.map(p => '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="4.2" fill="var(--brass)"><title>' + escapeHtml(p.label) + ': ' + p.val + '</title></circle>').join('') +
        '</svg>' +
        '<div style="display:flex; justify-content:space-between; font-size:0.72rem; color:var(--ink-muted); font-family:var(--font-mono);">' +
          '<span>' + escapeHtml(daily[0].date_label) + '</span>' +
          '<span>Peak: ' + maxVal + ' sessions/day</span>' +
          '<span>' + escapeHtml(daily[daily.length - 1].date_label) + '</span>' +
        '</div>';
    }

    function renderHourlyStudyHeatmap(tsData) {
      const wrap = document.getElementById('hourlyStudyHeatmapContainer');
      if (!wrap) return;
      const hourlyPoints = tsData?.timeseries?.hourly || tsData?.hourly || [];
      const hours = Array.from({ length: 24 }, (_, i) => {
        const prefix = String(i).padStart(2, '0') + ':';
        const found = hourlyPoints.find(p => p.hour === i || (p.hour_label && String(p.hour_label).startsWith(prefix)));
        return { hour: i, count: found ? (Number(found.sessions ?? found.count) || 0) : 0 };
      });
      const max = Math.max(...hours.map(h => h.count), 1);
      const peakHour = hours.reduce((best, h) => h.count > best.count ? h : best, hours[0]);

      wrap.innerHTML =
        '<div style="display:grid; grid-template-columns:repeat(24, 1fr); gap:3px; align-items:flex-end; height:128px; padding-bottom:1.4rem; position:relative;">' +
          hours.map(h => {
            const heightPct = h.count > 0 ? Math.max(12, Math.round((h.count / max) * 100)) : 6;
            const isPeak = h.hour >= 20 && h.hour <= 23;
            const barColor = h.count > 0 ? (isPeak ? 'var(--brass)' : 'var(--accent-ink)') : 'var(--surface-elevated)';
            const label = h.hour === 0 ? '12A' : (h.hour === 12 ? '12P' : (h.hour > 12 ? (h.hour - 12) + 'P' : h.hour + 'A'));
            return '<div style="display:flex; flex-direction:column; align-items:center; height:100%; justify-content:flex-end;" title="' + label + ': ' + h.count + ' sessions">' +
              '<div style="width:100%; height:' + heightPct + '%; background:' + barColor + '; border-radius:3px 3px 0 0; min-height:4px;"></div>' +
              '<span style="position:absolute; bottom:0; font-size:0.6rem; color:var(--ink-muted); font-family:var(--font-mono);">' + (h.hour % 4 === 0 ? label : '') + '</span>' +
            '</div>';
          }).join('') +
        '</div>' +
        '<div style="display:flex; justify-content:space-between; font-size:0.72rem; color:var(--ink-muted); border-top:1px solid var(--border); padding-top:0.45rem;">' +
          '<span>Evening Window: 8 PM–11 PM</span>' +
          '<span>Peak: <strong>' + peakHour.hour + ':00 (' + peakHour.count + ')</strong></span>' +
        '</div>';
    }

    function renderDeviceDonut(devData) {
      const wrap = document.getElementById('deviceDonutWrap');
      if (!wrap) return;
      const devices = devData?.devices || [];
      const networks = devData?.networks || [];
      lastDeviceData = devices;
      const total = devices.reduce((s, d) => s + (Number(d.count) || 0), 0);
      if (!total) {
        wrap.innerHTML = '<p class="panel-sub">No device hardware metrics logged yet.</p>';
        return;
      }
      const colors = ['var(--brass)', 'var(--accent-ink)', 'var(--info)', 'var(--warning)'];
      let offset = 0;
      const r = 40;
      const circ = 2 * Math.PI * r;
      const circles = devices.map((d, i) => {
        const val = Number(d.count) || 0;
        const dash = (val / total) * circ;
        const c = '<circle cx="52" cy="52" r="' + r + '" fill="transparent" stroke="' + colors[i % colors.length] + '" stroke-width="14" stroke-dasharray="' + dash.toFixed(1) + ' ' + circ.toFixed(1) + '" stroke-dashoffset="-' + offset.toFixed(1) + '" />';
        offset += dash;
        return c;
      }).join('');

      const netSummary = networks.slice(0, 3).map(n => (n.network_type || 'unknown') + ': ' + n.count).join(' · ');
      const legend = devices.map((d, i) => {
        const pct = Math.round(((Number(d.count) || 0) / total) * 100);
        return '<div style="display:flex; align-items:center; justify-content:space-between; gap:1rem; font-size:0.78rem;">' +
          '<span style="display:flex; align-items:center; gap:6px;"><span style="width:9px;height:9px;border-radius:50%;background:' + colors[i % colors.length] + ';"></span>' + escapeHtml(d.device_type || 'unknown') + '</span>' +
          '<strong style="font-family:var(--font-mono);">' + pct + '% (' + (d.count || 0) + ')</strong>' +
        '</div>';
      }).join('');

      wrap.innerHTML =
        '<svg width="104" height="104" viewBox="0 0 104 104" style="transform:rotate(-90deg); flex-shrink:0;">' + circles + '</svg>' +
        '<div style="display:flex; flex-direction:column; gap:0.45rem; flex:1;">' + legend +
          (netSummary ? '<div class="panel-sub" style="margin-top:0.25rem;">Networks: ' + escapeHtml(netSummary) + '</div>' : '') +
        '</div>';
    }

    function renderFunnel(fnData) {
      const wrap = document.getElementById('funnelContainer');
      if (!wrap) return;
      const f = fnData?.funnel || {};
      const steps = [
        { label: '1. App Landing Sessions', count: f.landing || 0, pct: 100, note: 'All unique entry sessions' },
        { label: '2. Syllabus Search Engaged', count: f.searched || 0, pct: f.pct_searched || 0, note: (f.step_1_to_2_drop || 0) + '% drop from landing' },
        { label: '3. Subject / Material Opened', count: f.inspected || 0, pct: f.pct_inspected || 0, note: (f.step_2_to_3_drop || 0) + '% step drop' },
        { label: '4. Sequential Search-to-PDF Read / Save', count: f.completed || 0, pct: f.pct_completed || 0, note: (f.overall_conversion || 0) + '% sequential conversion' }
      ];
      const directNote = (f.direct_discovery || 0) > 0
        ? '<div class="panel-sub" style="margin-top:0.5rem; padding-top:0.45rem; border-top:1px dashed var(--border);">+' + f.direct_discovery + ' sessions reached PDFs via direct course/resume links (' + (f.any_path_conversion || 0) + '% any-path completion)</div>'
        : '';
      wrap.innerHTML = steps.map(s =>
        '<div class="funnel-step">' +
          '<div class="bar-info"><strong>' + escapeHtml(s.label) + '</strong><span style="font-family:var(--font-mono);">' + s.count + ' (' + s.pct + '%)</span></div>' +
          '<div class="bar-track" style="margin-top:0.35rem;"><div class="bar-fill" style="width:' + Math.min(100, Math.max(s.count > 0 ? 4 : 0, s.pct)) + '%;"></div></div>' +
          '<div class="panel-sub" style="margin-top:0.25rem;">' + escapeHtml(s.note) + '</div>' +
        '</div>'
      ).join('') + directNote;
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
          '<div class="bar-track"><div class="bar-fill" style="width:' + pct + '%; background:var(--info);"></div></div>' +
        '</div>';
      }).join('') : '<p class="panel-sub">No geographic session data yet.</p>';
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
            const alpha = c > 0 ? Math.max(0.18, Math.min(0.85, c / max)).toFixed(2) : '0.04';
            return '<td style="text-align:center; font-family:var(--font-mono); background:rgba(14, 86, 72, ' + alpha + ');">' + c + '</td>';
          }).join('') +
          '</tr>'
        ).join('') +
        '</tbody></table>';
    }

    function renderSearchClustering(clusterData) {
      const wrap = document.getElementById('searchClusterContainer');
      if (!wrap) return;
      const clusters = clusterData?.clustering?.clusters || {};
      const entries = Object.entries(clusters);
      wrap.innerHTML = entries.length ? entries.map(([key, c]) =>
        '<div class="possibility-card">' +
          '<div style="display:flex; justify-content:space-between; align-items:center;"><strong>' + escapeHtml(key.replace(/_/g, ' ').toUpperCase()) + '</strong><span class="badge badge-brass">' + (c.total_hits || 0) + ' hits</span></div>' +
          '<p class="panel-sub">' + (c.count || 0) + ' unique unmet queries</p>' +
          '<p style="font-size:0.76rem;">' + escapeHtml(c.recommendation || '') + '</p>' +
        '</div>'
      ).join('') : '<p class="panel-sub">No unmet query clusters recorded.</p>';
    }

    function renderZeroSearches(rows) {
      lastZeroSearches = Array.isArray(rows) ? rows : [];
      const q = (document.getElementById('zeroSearchFilter')?.value || '').trim().toLowerCase();
      const body = document.getElementById('zeroSearchTableBody');
      if (!body) return;
      const filtered = q
        ? lastZeroSearches.filter(r => String(r.query || '').toLowerCase().includes(q) || String(r.category || '').toLowerCase().includes(q))
        : lastZeroSearches;
      body.innerHTML = filtered.length ? filtered.map(r =>
        '<tr>' +
          '<td><strong>' + escapeHtml(r.query) + '</strong></td>' +
          '<td><span class="badge">' + escapeHtml(r.category || 'ALL') + '</span></td>' +
          '<td style="font-family:var(--font-mono);">' + (r.hit_count || 1) + '</td>' +
          '<td style="white-space:nowrap;">' + escapeHtml(formatEventTime(r.last_searched)) + '</td>' +
        '</tr>'
      ).join('') : '<tr><td colspan="4" class="panel-sub">No matching unmet searches.</td></tr>';
    }

    function renderDegreeMarketShare(leaderboard) {
      const wrap = document.getElementById('degreeMarketShareContainer');
      if (!wrap) return;
      const rows = Array.isArray(leaderboard) ? leaderboard : [];
      const tiers = { FYUG: 0, UG: 0, PG: 0 };
      rows.forEach(r => {
        const tierRaw = String(r.level_tier || '').toUpperCase().trim();
        const p = String(r.programme || '').toUpperCase();
        const cnt = Number(r.session_count) || 0;
        if (tierRaw === 'FYUG' || /\b(FYUG|4YR|HONOURS)\b/.test(p) || p.includes('FYUG')) tiers.FYUG += cnt;
        else if (tierRaw === 'PG' || /^(MA|M\.A|MSC|M\.SC|MCOM|M\.COM|MCA|MBA)/.test(p) || p.includes('PG')) tiers.PG += cnt;
        else tiers.UG += cnt;
      });
      const total = tiers.FYUG + tiers.UG + tiers.PG;
      if (!total) {
        wrap.innerHTML = '<p class="panel-sub">No programme-tagged traffic yet.</p>';
        return;
      }
      const items = [
        { name: 'FYUG (4-Year Honours)', count: tiers.FYUG, color: 'var(--brass)' },
        { name: 'UG (BA / BSc / BCom / BCA / BBA)', count: tiers.UG, color: 'var(--accent-ink)' },
        { name: 'PG (MA / MSc / MCom)', count: tiers.PG, color: 'var(--info)' }
      ];
      wrap.innerHTML = items.map(it => {
        const pct = Math.round((it.count / total) * 100);
        return '<div class="bar-row">' +
          '<div class="bar-info"><span>' + escapeHtml(it.name) + '</span><strong style="font-family:var(--font-mono);">' + pct + '% (' + it.count + ')</strong></div>' +
          '<div class="bar-track"><div class="bar-fill" style="width:' + pct + '%; background:' + it.color + ';"></div></div>' +
        '</div>';
      }).join('');
    }

    function renderProgrammeSponsorship(lbData) {
      const body = document.getElementById('programmeSponsorshipTableBody');
      if (!body) return;
      const rows = lbData?.leaderboard || [];
      renderDegreeMarketShare(rows);
      if (!rows.length) {
        body.innerHTML = '<tr><td colspan="6" class="panel-sub">No programme demand recorded yet.</td></tr>';
        return;
      }
      body.innerHTML = rows.map(r => {
        const sessions = Number(r.session_count) || 0;
        const dwellHrs = (r.total_read_hours != null ? Number(r.total_read_hours) : (((Number(r.avg_dwell_sec) || 0) * sessions) / 3600)).toFixed(2);
        const dl = Number(r.download_count) || 0;
        const saveRate = sessions > 0 ? Math.min(100, Math.round((dl / sessions) * 100)) : 0;
        return '<tr>' +
          '<td><strong>' + escapeHtml(r.programme) + '</strong>' + (r.level_tier ? ' <span class="badge">' + escapeHtml(r.level_tier) + '</span>' : '') + '</td>' +
          '<td><code>' + escapeHtml(r.programme) + '</code></td>' +
          '<td>' + sessions + '</td>' +
          '<td>' + dwellHrs + ' h</td>' +
          '<td>' + dl + '</td>' +
          '<td><strong>' + saveRate + '%</strong></td>' +
        '</tr>';
      }).join('');
    }

    function renderPerfTab(perfData) {
      const p = perfData?.reader_perf || {};
      const metricsWrap = document.getElementById('perfMetricsContainer');
      if (metricsWrap) {
        const vitals = p.vitals || {};
        metricsWrap.innerHTML =
          '<div class="kpi-card"><div class="kpi-top"><span class="kpi-label">First-Page p50 / p95</span><span class="badge badge-info">PDF.js</span></div><div class="kpi-value">' + (p.first_page_p50_ms || 0) + ' / ' + (p.first_page_p95_ms || 0) + ' ms</div><div class="kpi-hint">' + (p.loads || 0) + ' document loads · ' + (p.lag_events || 0) + ' lag alerts</div></div>' +
          '<div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Zoom / In-PDF Search</span><span class="badge badge-brass">Reader UX</span></div><div class="kpi-value">' + (p.zoom_events || 0) + ' / ' + (p.pdf_searches || 0) + '</div><div class="kpi-hint">Focused zoom &amp; Ctrl+F usage</div></div>' +
          '<div class="kpi-card"><div class="kpi-top"><span class="kpi-label">LCP / FCP (p75)</span><span class="badge badge-success">Web Vitals</span></div><div class="kpi-value">' + (vitals.lcp_ms || 0) + ' / ' + (vitals.fcp_ms || 0) + ' ms</div><div class="kpi-hint">75th percentile paint &amp; content</div></div>' +
          '<div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Layout Shift CLS (p75)</span><span class="badge">Stability</span></div><div class="kpi-value">' + (vitals.cls ?? 0) + '</div><div class="kpi-hint">Target &lt; 0.10</div></div>';
      }

      const srcWrap = document.getElementById('perfSourcesContainer');
      if (srcWrap) {
        const sources = p.sources || {};
        const total = Object.values(sources).reduce((s, n) => s + (Number(n) || 0), 0) || 1;
        srcWrap.innerHTML = Object.entries(sources).map(([k, v]) => {
          const pct = Math.round(((Number(v) || 0) / total) * 100);
          return '<div class="bar-row">' +
            '<div class="bar-info"><span>Transport: <strong>' + escapeHtml(k) + '</strong></span><span style="font-family:var(--font-mono);">' + (v || 0) + ' (' + pct + '%)</span></div>' +
            '<div class="bar-track"><div class="bar-fill" style="width:' + pct + '%;"></div></div>' +
          '</div>';
        }).join('');
      }

      const errBody = document.getElementById('perfErrorsTableBody');
      if (errBody) {
        const errs = p.errors || [];
        lastPerfErrors = errs;
        if (!errs.length) {
          errBody.innerHTML = '<tr><td colspan="4" class="panel-sub">Zero runtime or reader errors recorded.</td></tr>';
          return;
        }
        errBody.innerHTML = errs.map((er, idx) =>
          '<tr data-err-idx="' + idx + '">' +
            '<td style="white-space:nowrap;">' + escapeHtml(formatEventTime(er.created_at)) + '</td>' +
            '<td><span class="badge badge-danger">' + escapeHtml(er.event_type) + '</span></td>' +
            '<td><code>' + escapeHtml(er.page_url || '/') + '</code></td>' +
            '<td>' + escapeHtml(er.details?.message || er.details?.msg || er.details?.reason || er.details_json || 'Unknown error') + '</td>' +
          '</tr>'
        ).join('');
        errBody.querySelectorAll('[data-err-idx]').forEach(row => {
          row.addEventListener('click', () => {
            const er = lastPerfErrors[Number(row.getAttribute('data-err-idx'))];
            if (!er) return;
            openDrilldown(
              'Error Detail · ' + er.event_type,
              (er.page_url || '/') + ' · ' + formatEventTime(er.created_at),
              '<pre style="background:var(--surface-elevated); padding:0.85rem; border-radius:8px; overflow:auto; max-height:340px; font-family:var(--font-mono); font-size:0.75rem;">' +
                escapeHtml(JSON.stringify(er.details || er, null, 2)) +
              '</pre>'
            );
          });
        });
      }
    }

    function renderFrictionIndex(ov) {
      const fi = ov?.friction_index || {};
      const badge = document.getElementById('frictionScoreBadge');
      const wrap = document.getElementById('frictionSummaryContainer');
      const healthScore = fi.health_score ?? fi.score ?? 100;
      if (badge) {
        const status = fi.status || 'LOW';
        badge.textContent = 'UX Health: ' + healthScore + '/100 (' + status + ')';
        badge.className = 'badge ' + (status === 'ELEVATED' ? 'badge-danger' : (status === 'MODERATE' ? 'badge-warning' : 'badge-success'));
      }
      if (wrap) {
        wrap.innerHTML =
          '<div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Rage Clicks (×3)</span></div><div class="kpi-value" style="color:var(--danger);">' + (fi.rages || 0) + '</div><div class="kpi-hint">Rapid frustration taps</div></div>' +
          '<div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Dead / Lag (×1.5 / ×1)</span></div><div class="kpi-value" style="color:var(--warning);">' + (fi.deads || 0) + ' / ' + (fi.lags || 0) + '</div><div class="kpi-hint">Inert clicks &amp; UI lag spikes</div></div>' +
          '<div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Runtime Errors (×5)</span></div><div class="kpi-value" style="color:var(--info);">' + (fi.errors || 0) + '</div><div class="kpi-hint">JS, PDF, Asset &amp; API errors</div></div>' +
          '<div class="kpi-card"><div class="kpi-top"><span class="kpi-label">UX Health Score</span></div><div class="kpi-value">' + healthScore + '<span style="font-size:0.85rem;color:var(--ink-muted);">/100</span></div><div class="kpi-hint">Rate: ' + (fi.weighted_rate ?? 0) + ' / session</div></div>';
      }
    }

    async function openUserTimeline(uid) {
      if (!uid) return;
      openDrilldown('User Flow Timeline · ' + uid, 'Loading chronological steps & issue history…', '<p class="panel-sub">Querying events &amp; sessions…</p>');
      try {
        const data = await fetchApi('user_timeline', '&uid=' + encodeURIComponent(uid), { skipCache: true });
        const user = data?.user || { user_id: uid };
        const sessions = data?.sessions || [];
        const timeline = data?.timeline || [];
        const latestSess = sessions[0] || {};
        const headerHtml =
          '<div style="display:flex; flex-wrap:wrap; gap:0.45rem; margin-bottom:0.9rem;">' +
            '<span class="badge badge-info">Sessions: ' + (user.total_sessions || sessions.length || 0) + '</span>' +
            '<span class="badge">Reads: ' + (user.total_reads || 0) + '</span>' +
            '<span class="badge">Saves: ' + (user.total_downloads || 0) + '</span>' +
            (user.device_type ? '<span class="badge">' + escapeHtml(user.device_type) + (latestSess.ram_gb ? ' · ' + latestSess.ram_gb + 'GB' : '') + '</span>' : '') +
            (latestSess.network_type ? '<span class="badge">' + escapeHtml(latestSess.network_type) + '</span>' : '') +
          '</div>';
        const stepsHtml = timeline.length
          ? '<div class="user-timeline-list">' + timeline.map(ev => {
              const t = String(ev.event_type || '');
              const isErr = /error|rejection|not_found_hit/.test(t);
              const isLag = /lag|slow|rage/.test(t);
              const d = ev.details || {};
              const summaryParts = [];
              if (d.prog) summaryParts.push(d.prog);
              if (d.code) summaryParts.push(d.code);
              if (d.q) summaryParts.push('q="' + d.q + '"');
              if (d.route) summaryParts.push('route=' + d.route + (d.dwell_ms ? ' (' + d.dwell_ms + 'ms)' : ''));
              if (d.first_page_ms) summaryParts.push(d.first_page_ms + 'ms (' + (d.source || '') + ')');
              if (d.duration_ms) summaryParts.push('lag=' + d.duration_ms + 'ms');
              if (d.message) summaryParts.push(String(d.message).slice(0, 120));
              if (d.selector) summaryParts.push(d.selector);
              return '<div class="timeline-step ' + (isErr ? 'is-error' : (isLag ? 'is-lag' : '')) + '">' +
                '<div class="timeline-step-head">' +
                  '<span class="badge ' + (isErr ? 'badge-danger' : (isLag ? 'badge-warning' : 'badge-accent')) + '">' + escapeHtml(t) + '</span>' +
                  '<span class="panel-sub">' + escapeHtml(formatEventTime(ev.created_at)) + ' · <code>' + escapeHtml(ev.page_url || '/') + '</code></span>' +
                '</div>' +
                (summaryParts.length ? '<div class="timeline-step-meta">' + escapeHtml(summaryParts.join(' · ')) + '</div>' : '') +
              '</div>';
            }).join('') + '</div>'
          : '<p class="panel-sub">No recorded workflow events for this user ID yet.</p>';
        if (drilldownTitle) drilldownTitle.textContent = 'User Flow · ' + uid;
        if (drilldownSubtitle) drilldownSubtitle.textContent = ([user.city, user.region].filter(Boolean).join(', ') || 'Unknown location') + ' · Last seen ' + formatEventTime(user.last_seen);
        if (drilldownBody) drilldownBody.innerHTML = headerHtml + stepsHtml;
      } catch (err) {
        if (drilldownBody) drilldownBody.innerHTML = '<p class="panel-sub" style="color:var(--danger);">Failed to load user timeline: ' + escapeHtml(err.message) + '</p>';
      }
    }

    function renderUsersTab(usersData) {
      const uObj = usersData?.users || {};
      const sum = uObj.summary || {};
      const list = Array.isArray(uObj.list) ? uObj.list : [];
      lastUsersList = list;
      setElText('tabUsersCount', sum.total_users ?? list.length ?? 0);

      const sumWrap = document.getElementById('usersSummaryContainer');
      if (sumWrap) {
        const erroredCount = list.filter(u => (u.error_count || 0) > 0).length;
        const laggyCount = list.filter(u => (u.lag_count || 0) > 0 || (u.rage_count || 0) > 0).length;
        sumWrap.innerHTML =
          '<div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Tracked Users</span></div><div class="kpi-value">' + (sum.total_users || 0) + '</div><div class="kpi-hint">' + (sum.returning_users || 0) + ' returning · ' + (sum.new_users || 0) + ' new</div></div>' +
          '<div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Reads / Offline Saves</span></div><div class="kpi-value">' + (sum.total_user_reads || 0) + ' / ' + (sum.total_user_downloads || 0) + '</div><div class="kpi-hint">Lifetime user library actions</div></div>' +
          '<div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Users With Lags / Frictions</span></div><div class="kpi-value" style="color:var(--warning);">' + laggyCount + '</div><div class="kpi-hint">Long tasks, slow PDFs, or rage clicks</div></div>' +
          '<div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Users With Errors</span></div><div class="kpi-value" style="color:var(--danger);">' + erroredCount + '</div><div class="kpi-hint">JS, reader, asset, or API errors</div></div>';
      }

      const tbody = document.getElementById('usersTableBody');
      if (!tbody) return;
      if (!list.length) {
        tbody.innerHTML = '<tr><td colspan="8" class="panel-sub">No matching tracked users yet.</td></tr>';
        return;
      }

      tbody.innerHTML = list.map(u => {
        const health = u.health_status || 'Healthy';
        const healthCls = health === 'Errored' ? 'badge-danger' : (health === 'Slow / Lag' ? 'badge-warning' : 'badge-success');
        const loc = [u.city, u.region].filter(Boolean).join(', ') || 'Unknown';
        return '<tr data-uid="' + escapeHtml(u.user_id) + '">' +
          '<td><code>' + escapeHtml(u.user_id) + '</code><br><small class="panel-sub">Last: ' + escapeHtml(formatEventTime(u.last_seen)) + '</small></td>' +
          '<td>' + escapeHtml(loc) + '<br><small class="panel-sub">' + escapeHtml(u.device_type || 'unknown') + '</small></td>' +
          '<td style="font-family:var(--font-mono);">' + (u.total_sessions || 1) + '</td>' +
          '<td style="font-family:var(--font-mono);">' + (u.total_reads || 0) + ' / ' + (u.total_downloads || 0) + '</td>' +
          '<td style="font-family:var(--font-mono);">' + escapeHtml(formatDuration(u.total_dwell_sec || 0)) + '</td>' +
          '<td style="font-family:var(--font-mono);">' + (u.error_count || 0) + ' err / ' + ((u.lag_count || 0) + (u.rage_count || 0)) + ' lag</td>' +
          '<td><span class="badge ' + healthCls + '">' + escapeHtml(health) + '</span></td>' +
          '<td><button type="button" class="btn btn-sm btn-accent" data-inspect-uid="' + escapeHtml(u.user_id) + '">Inspect Flow</button></td>' +
        '</tr>';
      }).join('');

      tbody.querySelectorAll('[data-uid]').forEach(row => {
        row.addEventListener('click', () => {
          openUserTimeline(row.getAttribute('data-uid'));
        });
      });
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
          '<td style="white-space:nowrap;">' + escapeHtml(formatEventTime(r.last_rage)) + '</td>' +
        '</tr>'
      ).join('') : '<tr><td colspan="4" class="panel-sub">No rage clicks recorded.</td></tr>';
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
        ).join('') : '<tr><td colspan="4" class="panel-sub">No UI click attention recorded yet.</td></tr>';
      }
      if (ign) {
        const lows = ui.ignored_elements || ui.low_engagement_elements || [];
        const deads = ui.dead_clicks || ui.dead_clicks_sample || [];
        const cards = [];
        deads.slice(0, 4).forEach(dc => {
          cards.push('<div class="possibility-card"><span class="badge badge-warning">Dead Click · ' + escapeHtml(dc.zone || 'content') + '</span><strong>' + escapeHtml(dc.element || 'element') + '</strong><p class="panel-sub">"' + escapeHtml(dc.text || '—') + '" at ' + (dc.x_pct ?? 50) + '%, ' + (dc.y_pct ?? 50) + '%</p></div>');
        });
        lows.slice(0, 4).forEach(el => {
          cards.push('<div class="possibility-card"><span class="badge">Low Engagement</span><strong>' + escapeHtml(el.label || el.element) + '</strong><p class="panel-sub">' + escapeHtml(el.reason || '') + '</p><p style="font-size:0.76rem;">' + escapeHtml(el.recommendation || '') + '</p></div>');
        });
        ign.innerHTML = cards.join('') || '<p class="panel-sub">No dead clicks or ignored UI targets detected.</p>';
      }
    }

    function renderPossibilities(items) {
      const wrap = document.getElementById('possibilitiesContainer');
      if (!wrap) return;
      const list = Array.isArray(items) ? items : [];
      wrap.innerHTML = list.length ? list.map((p, idx) =>
        '<div class="possibility-card" data-poss-idx="' + idx + '">' +
          '<div style="display:flex; justify-content:space-between; align-items:center;"><span class="badge ' + (p.severity === 'HIGH' ? 'badge-danger' : 'badge-warning') + '">' + escapeHtml(p.severity || 'INFO') + '</span><span class="panel-sub">' + escapeHtml(p.category || '') + '</span></div>' +
          '<strong>' + escapeHtml(p.target || 'System') + '</strong>' +
          '<p class="panel-sub">' + escapeHtml(p.evidence || '') + '</p>' +
          '<p style="font-size:0.77rem;">' + escapeHtml(p.recommendation || '') + '</p>' +
        '</div>'
      ).join('') : '<p class="panel-sub">No active heuristic recommendations yet.</p>';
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

    function renderFeedbackTab(fbData) {
      const fb = fbData?.feedback || {};
      const sum = fb.summary || lastFeedbackSummary || {};
      lastFeedbackSummary = sum;
      const allItems = fb.items || [];
      lastFeedbackItems = allItems;

      const items = activeFeedbackStatus === 'all'
        ? allItems
        : allItems.filter(it => (it.status || 'new') === activeFeedbackStatus);

      const sumWrap = document.getElementById('feedbackSummaryContainer');
      if (sumWrap) {
        sumWrap.innerHTML =
          '<div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Total Feedback</span></div><div class="kpi-value">' + (sum.total || 0) + '</div><div class="kpi-hint">All categories</div></div>' +
          '<div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Unread (New)</span></div><div class="kpi-value" style="color:var(--warning);">' + (sum.unread_count || 0) + '</div><div class="kpi-hint">Needs triage</div></div>' +
          '<div class="kpi-card"><div class="kpi-top"><span class="kpi-label">App Feedback</span></div><div class="kpi-value" style="color:var(--info);">' + (sum.app_feedback || 0) + '</div><div class="kpi-hint">UX &amp; feature requests</div></div>' +
          '<div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Document Issues</span></div><div class="kpi-value" style="color:var(--danger);">' + (sum.doc_issues || 0) + '</div><div class="kpi-hint">Broken / mismatched PDFs</div></div>';
      }

      const tbody = document.getElementById('feedbackTableBody');
      if (!tbody) return;
      if (!items.length) {
        tbody.innerHTML = '<tr><td colspan="6" class="panel-sub">No matching feedback submissions.</td></tr>';
        return;
      }

      tbody.innerHTML = items.map(item => {
        const realIdx = allItems.indexOf(item);
        const badgeCls = item.status === 'fixed' ? 'badge-success' : (item.status === 'reviewed' ? 'badge-info' : 'badge-warning');
        return '<tr>' +
          '<td style="white-space:nowrap;">' + escapeHtml(formatEventTime(item.created_at)) + '</td>' +
          '<td><span class="badge">' + escapeHtml(item.kind) + '</span><br><small class="panel-sub">' + escapeHtml(item.category || 'general') + (item.sentiment ? ' · ' + escapeHtml(item.sentiment) : '') + '</small></td>' +
          '<td>' + escapeHtml(item.message) + (item.doc_title ? '<br><small class="panel-sub">Doc: ' + escapeHtml(item.doc_title) + ' (' + escapeHtml(item.doc_spec || '') + ')</small>' : '') + '</td>' +
          '<td>' + escapeHtml(item.contact || '—') + '</td>' +
          '<td><span class="badge ' + badgeCls + '">' + escapeHtml(item.status || 'new') + '</span></td>' +
          '<td style="white-space:nowrap; display:flex; gap:4px; flex-wrap:wrap;">' +
            '<button type="button" class="btn btn-sm" data-fb-diag="' + realIdx + '">Diagnostics</button>' +
            (item.status !== 'reviewed' ? '<button type="button" class="btn btn-sm" data-fb-status="reviewed" data-fb-id="' + item.id + '">Review</button>' : '') +
            (item.status !== 'fixed' ? '<button type="button" class="btn btn-sm btn-accent" data-fb-status="fixed" data-fb-id="' + item.id + '">Fixed</button>' : '') +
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
            await loadTabData('tabFeedback');
          } catch (err) {
            showToast('Update failed: ' + err.message);
          }
        });
      });
    }

    function renderMonetization(monData, partnerData) {
      const m = monData?.monetization || {};
      const ov = lastOverviewData?.overview || {};
      const dls = ov.total_downloads || 0;
      setElText('cockpitTotalDownloadsCount', dls);
      setElText('cockpitTotalSavingsInr', '₹' + (dls * 280).toLocaleString('en-IN'));

      setElText('kpiModalImpressions', m.impressions ?? 0);
      setElText('kpiConversionRate', (m.conversion_rate ?? 0) + '%');
      setElText('badgeConversionRate', (m.conversion_rate ?? 0) + '%');
      setElText('kpiTotalIntents', m.total_intents ?? 0);
      setElText('kpiGrossIntent', '₹' + (m.gross_intent_inr ?? 0));
      setElText('kpiAvgDwellPay', formatDuration(m.avg_dwell_pay_seconds ?? 0));
      setElText('kpiDwellPaySec', formatDuration(m.avg_dwell_pay_seconds ?? 0));
      setElText('kpiDwellBounceSec', formatDuration(m.avg_dwell_bounce_seconds ?? 0));

      const chipWrap = document.getElementById('chipDistributionContainer');
      if (chipWrap) {
        const chips = m.chip_breakdown || {};
        const total = Object.values(chips).reduce((s, n) => s + (Number(n) || 0), 0) || 1;
        chipWrap.innerHTML = Object.entries(chips).map(([amt, cnt]) => {
          const pct = Math.round(((Number(cnt) || 0) / total) * 100);
          return '<div class="bar-row">' +
            '<div class="bar-info"><span>₹' + escapeHtml(amt) + '</span><span style="font-family:var(--font-mono);">' + (cnt || 0) + ' (' + pct + '%)</span></div>' +
            '<div class="bar-track"><div class="bar-fill" style="width:' + pct + '%; background:var(--brass);"></div></div>' +
          '</div>';
        }).join('') || '<p class="panel-sub">No support chip selections yet.</p>';
      }

      const chanWrap = document.getElementById('channelDistributionContainer');
      if (chanWrap) {
        const ch = m.channel_breakdown || {};
        const dm = m.dismissal_breakdown || {};
        const rows = [
          ['UPI App Deep-Link Taps', ch.upi_tap || 0],
          ['UPI VPA Copies', ch.vpa_copy || 0],
          ['QR Downloads', ch.qr_download || 0],
          ['Dismissals (Close)', dm.close_btn || 0]
        ];
        const max = Math.max(...rows.map(r => r[1]), 1);
        chanWrap.innerHTML = rows.map(([label, val]) =>
          '<div class="bar-row">' +
            '<div class="bar-info"><span>' + escapeHtml(label) + '</span><strong style="font-family:var(--font-mono);">' + val + '</strong></div>' +
            '<div class="bar-track"><div class="bar-fill" style="width:' + Math.round((val / max) * 100) + '%; background:var(--info);"></div></div>' +
          '</div>'
        ).join('');
      }

      const partnerBody = document.getElementById('partnerInquiriesBody');
      if (partnerBody) {
        const leads = partnerData?.inquiries || [];
        partnerBody.innerHTML = leads.length ? leads.map(l =>
          '<tr>' +
            '<td><strong>' + escapeHtml(l.brand_name || '—') + '</strong></td>' +
            '<td>' + escapeHtml(l.category || '—') + '</td>' +
            '<td>' + escapeHtml(l.district || '—') + '</td>' +
            '<td><span class="badge">' + escapeHtml(l.contact || '—') + '</span></td>' +
            '<td style="white-space:nowrap;">' + escapeHtml(formatEventTime(l.created_at)) + '</td>' +
          '</tr>'
        ).join('') : '<tr><td colspan="5" class="panel-sub">No partner inquiries logged.</td></tr>';
      }
    }

    function renderMonetizationHeuristics(heurData) {
      const wrap = document.getElementById('monetizationHeuristicsContainer');
      if (!wrap) return;
      const items = heurData?.ui_heuristics || [];
      wrap.innerHTML = items.length ? items.map(h =>
        '<div class="possibility-card">' +
          '<span class="badge badge-accent">' + escapeHtml(h.target || h.impact || 'Insight') + '</span>' +
          '<strong>' + escapeHtml(h.headline || '') + '</strong>' +
          '<p class="panel-sub">' + escapeHtml(h.evidence || '') + '</p>' +
          '<p style="font-size:0.76rem;">' + escapeHtml(h.recommendation || '') + '</p>' +
        '</div>'
      ).join('') : '<p class="panel-sub">No heuristic notes yet.</p>';
    }

    function renderRecentEvents(events) {
      lastRecentEvents = Array.isArray(events) ? events : [];
      const wrap = document.getElementById('activityFeed');
      if (!wrap) return;
      const q = (document.getElementById('eventsFilterInput')?.value || '').trim().toLowerCase();
      const typeSel = (document.getElementById('eventsTypeFilter')?.value || 'all').toLowerCase();

      const filtered = lastRecentEvents.filter(e => {
        if (typeSel !== 'all') {
          const et = String(e.event_type || '').toLowerCase();
          if (typeSel === 'js_error') {
            if (!['js_error', 'promise_rejection', 'reader_error', 'asset_error', 'api_error'].includes(et)) return false;
          } else if (et !== typeSel) {
            return false;
          }
        }
        if (!q) return true;
        return (
          String(e.event_type || '').toLowerCase().includes(q) ||
          String(e.page_url || '').toLowerCase().includes(q) ||
          String(e.selector || '').toLowerCase().includes(q) ||
          String(e.text_snippet || '').toLowerCase().includes(q) ||
          String(e.details_json || '').toLowerCase().includes(q)
        );
      });

      if (!filtered.length) {
        wrap.innerHTML = '<div class="panel-sub" style="padding:0.75rem 0;">No telemetry events matching filter.</div>';
        return;
      }

      wrap.innerHTML =
        '<table class="data-table"><thead><tr><th>Time</th><th>Event</th><th>Page / Target</th><th>Details</th></tr></thead><tbody>' +
        filtered.slice(0, 100).map(e => {
          const idx = lastRecentEvents.indexOf(e);
          return '<tr data-evt-idx="' + idx + '">' +
            '<td style="white-space:nowrap;">' + escapeHtml(formatEventTime(e.created_at)) + '</td>' +
            '<td><span class="badge">' + escapeHtml(e.event_type) + '</span></td>' +
            '<td><code>' + escapeHtml(e.page_url || '/') + '</code>' + (e.selector ? ' <small class="panel-sub">' + escapeHtml(e.selector) + '</small>' : '') + '</td>' +
            '<td style="max-width:360px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-family:var(--font-mono); font-size:0.72rem;">' + escapeHtml(e.details_json || e.text_snippet || '—') + '</td>' +
          '</tr>';
        }).join('') +
        '</tbody></table>';

      wrap.querySelectorAll('[data-evt-idx]').forEach(row => {
        row.addEventListener('click', () => {
          const evt = lastRecentEvents[Number(row.getAttribute('data-evt-idx'))];
          if (!evt) return;
          let details = evt.details_json || '{}';
          try { details = JSON.stringify(JSON.parse(details), null, 2); } catch (_) {}
          openDrilldown(
            'Event · ' + evt.event_type,
            (evt.page_url || '/') + ' · ' + formatEventTime(evt.created_at),
            '<p style="margin-bottom:0.5rem;"><strong>Session:</strong> <code>' + escapeHtml(evt.session_id) + '</code></p>' +
            (evt.selector ? '<p style="margin-bottom:0.5rem;"><strong>Target:</strong> <code>' + escapeHtml(evt.selector) + '</code></p>' : '') +
            '<pre style="background:var(--surface-elevated); padding:0.85rem; border-radius:8px; overflow:auto; max-height:320px; font-family:var(--font-mono); font-size:0.75rem;">' + escapeHtml(details) + '</pre>'
          );
        });
      });
    }

    async function loadTabData(tabId) {
      const tf = '&timeframe=' + encodeURIComponent(currentPeriod) + '&period=' + encodeURIComponent(currentPeriod);
      try {
        if (tabId === 'tabPulse') {
          const [ts, dev, fn, geo, hm] = await Promise.all([
            fetchApi('timeseries', tf),
            fetchApi('devices', tf),
            fetchApi('funnel', tf),
            fetchApi('geo', tf),
            fetchApi('heatmatrix', tf)
          ]);
          renderTimeSeriesChart(ts);
          renderHourlyStudyHeatmap(ts);
          renderDeviceDonut(dev);
          renderFunnel(fn);
          renderGeo(geo?.geo || []);
          renderHeatMatrix(hm?.heatmatrix || []);
        } else if (tabId === 'tabUsers') {
          const uq = (document.getElementById('userSearchInput')?.value || '').trim();
          const uParams = '&filter=' + encodeURIComponent(activeUserFilter) + (uq ? '&q=' + encodeURIComponent(uq) : '');
          const us = await fetchApi('users', uParams, { skipCache: true });
          renderUsersTab(us);
        } else if (tabId === 'tabSearches') {
          const [zs, cl, lb] = await Promise.all([
            fetchApi('zero_searches', tf),
            fetchApi('search_clustering', tf),
            fetchApi('programme_leaderboard', tf)
          ]);
          renderSearchClustering(cl);
          renderZeroSearches(zs?.zero_searches || []);
          renderProgrammeSponsorship(lb);
        } else if (tabId === 'tabPerf') {
          const pf = await fetchApi('reader_perf', tf);
          renderPerfTab(pf);
        } else if (tabId === 'tabFriction') {
          const [fr, att, ps] = await Promise.all([
            fetchApi('frictions', tf),
            fetchApi('ui_attention', tf),
            fetchApi('possibilities')
          ]);
          renderFrictionIndex(lastOverviewData?.overview || {});
          renderRageClicks(fr?.rage_clicks || []);
          renderUiAttention(att);
          renderPossibilities(ps?.possibilities || []);
        } else if (tabId === 'tabFeedback') {
          const fb = await fetchApi('feedback', '&kind=' + encodeURIComponent(activeFeedbackKind), { skipCache: true });
          renderFeedbackTab(fb);
        } else if (tabId === 'tabMonetization') {
          const [mon, leads, heur] = await Promise.all([
            fetchApi('monetization', tf),
            fetchApi('partner_inquiries'),
            fetchApi('ui_heuristics')
          ]);
          renderMonetization(mon, leads);
          renderMonetizationHeuristics(heur);
        } else if (tabId === 'tabEvents') {
          const ev = await fetchApi('recent_events', tf);
          renderRecentEvents(ev?.recent_events || ev?.events || []);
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
          fetchApi('comparison', '&period=' + encodeURIComponent(currentPeriod))
        ]);
        renderOverview(ov);
        renderRealtime(rt);
        renderDeltas(comp);
        await loadTabData(activeTab);
        if (lastUpdatedTimestamp) {
          lastUpdatedTimestamp.textContent = 'Synced ' + new Date().toLocaleTimeString('en-IN');
        }
      } catch (err) {
        console.warn('[Dashboard Sync Error]', err);
      }
    }

    async function runExport(format, filename, actionType) {
      try {
        const url = getApiBase() + '/api/analytics/query?action=export&format=' + encodeURIComponent(format);
        const res = await fetch(url, { headers: { 'Authorization': 'Bearer ' + currentToken } });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const text = await res.text();
        if (actionType === 'copy') {
          await navigator.clipboard.writeText(text);
          showToast('Optimization brief copied to clipboard');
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

    // Export dropdown accessible toggle
    exportBtn?.addEventListener('click', e => {
      e.stopPropagation();
      const isOpen = exportDropdown?.classList.toggle('open');
      exportBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    });
    document.addEventListener('click', e => {
      if (exportDropdown && !exportDropdown.contains(e.target)) {
        exportDropdown.classList.remove('open');
        exportBtn?.setAttribute('aria-expanded', 'false');
      }
    });

    // Reset Data Flow
    resetDataBtn?.addEventListener('click', () => {
      const targetName = (isLocalHost && activeDataSource === 'local') ? 'Local SQLite Database' : 'Cloudflare D1 Edge Database';
      openDrilldown(
        'Reset All Telemetry & Analytics Data',
        'Permanent wipe of ' + targetName + ' to start fresh from zero',
        '<div style="display:flex; flex-direction:column; gap:0.85rem;">' +
          '<p>This clears all recorded sessions, users, interaction events, zero-search queries, rage clicks, reading dwell logs, feedback entries, and support claims in <strong>' + escapeHtml(targetName) + '</strong>.</p>' +
          '<label for="resetConfirmInput" style="font-size:0.78rem; font-weight:700;">Type <code>RESET</code> below to confirm:</label>' +
          '<input type="text" id="resetConfirmInput" class="auth-input" placeholder="RESET" autocomplete="off">' +
          '<button type="button" class="btn btn-danger-outline" id="confirmResetExecBtn" disabled>Erase All Analytics &amp; Start From Zero</button>' +
        '</div>'
      );
      const inp = document.getElementById('resetConfirmInput');
      const execBtn = document.getElementById('confirmResetExecBtn');
      inp?.addEventListener('input', () => {
        if (execBtn) execBtn.disabled = inp.value.trim().toUpperCase() !== 'RESET';
      });
      execBtn?.addEventListener('click', async () => {
        if (!execBtn || execBtn.disabled) return;
        execBtn.disabled = true;
        execBtn.textContent = 'Clearing…';
        try {
          await fetchApi('reset_telemetry', '', {
            method: 'POST',
            body: { confirm: 'RESET_ALL_TELEMETRY' },
            skipCache: true
          });
          sessionStorage.removeItem('sgou_slate_dismissed');
          queryClientCache.clear();
          closeDrilldown();
          showToast('All telemetry & analytics cleared cleanly');
          await loadAllData(true);
        } catch (err) {
          showToast('Reset failed: ' + err.message);
          execBtn.disabled = false;
          execBtn.textContent = 'Erase All Analytics & Start From Zero';
        }
      });
    });

    // Token & Refresh controls
    saveTokenBtn?.addEventListener('click', () => {
      currentToken = (adminTokenInput?.value || '').trim();
      localStorage.setItem('sgou_admin_token', currentToken);
      loadAllData(true);
    });
    clearTokenBtn?.addEventListener('click', () => {
      currentToken = '';
      localStorage.removeItem('sgou_admin_token');
      sessionStorage.removeItem('sgou_admin_token');
      if (adminTokenInput) adminTokenInput.value = '';
      queryClientCache.clear();
      if (authStatusBadge) authStatusBadge.innerHTML = '<span class="badge badge-warning">Signed out — Enter token to connect</span>';
      showToast('Admin token cleared');
    });
    adminTokenInput?.addEventListener('keydown', e => {
      if (e.key === 'Enter') saveTokenBtn?.click();
    });
    refreshBtn?.addEventListener('click', () => {
      loadAllData(true);
      showToast('Telemetry synced');
    });
    btnRunDiagnostics?.addEventListener('click', () => {
      loadAllData(true);
      showToast('Live sync check complete');
    });
    btnDismissSlate?.addEventListener('click', () => {
      sessionStorage.setItem('sgou_slate_dismissed', '1');
      if (cleanSlateBanner) cleanSlateBanner.style.display = 'none';
    });

    // Period controls
    document.querySelectorAll('.ds-btn[data-period]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.ds-btn[data-period]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        currentPeriod = btn.getAttribute('data-period') || 'today';
        loadAllData(true);
      });
    });

    // Tab navigation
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

    // Filters
    document.querySelectorAll('[data-fb-kind]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-fb-kind]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        activeFeedbackKind = btn.getAttribute('data-fb-kind') || 'all';
        loadTabData('tabFeedback');
      });
    });
    document.querySelectorAll('[data-fb-filter-status]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-fb-filter-status]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        activeFeedbackStatus = btn.getAttribute('data-fb-filter-status') || 'all';
        renderFeedbackTab({ feedback: { summary: lastFeedbackSummary, items: lastFeedbackItems } });
        loadTabData('tabFeedback');
      });
    });

    document.querySelectorAll('[data-user-filter]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-user-filter]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        activeUserFilter = btn.getAttribute('data-user-filter') || 'all';
        loadTabData('tabUsers');
      });
    });

    let userSearchTimer = null;
    document.getElementById('userSearchInput')?.addEventListener('input', () => {
      if (userSearchTimer) clearTimeout(userSearchTimer);
      userSearchTimer = setTimeout(() => loadTabData('tabUsers'), 220);
    });

    document.getElementById('zeroSearchFilter')?.addEventListener('input', () => renderZeroSearches(lastZeroSearches));
    document.getElementById('rageClickFilter')?.addEventListener('input', () => renderRageClicks(lastRageClicks));
    document.getElementById('eventsFilterInput')?.addEventListener('input', () => renderRecentEvents(lastRecentEvents));
    document.getElementById('eventsTypeFilter')?.addEventListener('change', () => renderRecentEvents(lastRecentEvents));

    // Export actions
    document.getElementById('btnExportJson')?.addEventListener('click', () => { exportDropdown?.classList.remove('open'); runExport('json', 'sgou-analytics.json', 'download'); });
    document.getElementById('btnExportCsv')?.addEventListener('click', () => { exportDropdown?.classList.remove('open'); runExport('csv', 'sgou-analytics.csv', 'download'); });
    document.getElementById('btnCopyAiPrompt')?.addEventListener('click', () => { exportDropdown?.classList.remove('open'); runExport('ai_prompt', 'sgou-ai-brief.md', 'copy'); });
    document.getElementById('btnDownloadAiPrompt')?.addEventListener('click', () => { exportDropdown?.classList.remove('open'); runExport('ai_prompt', 'sgou-ai-brief.md', 'download'); });

    // KPI drilldowns
    document.getElementById('cardTotalSessions')?.addEventListener('click', () => {
      const ov = lastOverviewData?.overview || {};
      const devHtml = (lastDeviceData || []).map(d => '<li><strong>' + escapeHtml(d.device_type) + ':</strong> ' + (d.count || 0) + ' sessions</li>').join('');
      openDrilldown(
        'Session Inventory & Platform Breakdown',
        'Active timeframe: ' + currentPeriod,
        '<p><strong>Total Sessions:</strong> ' + (ov.total_sessions || 0) + ' · <strong>Today:</strong> ' + (ov.today_sessions || 0) + ' · <strong>Reads:</strong> ' + (ov.total_reads || 0) + ' · <strong>Saves:</strong> ' + (ov.total_downloads || 0) + '</p>' +
        '<ul style="padding-left:1.2rem; margin-top:0.75rem; line-height:1.7;">' + (devHtml || '<li>No device metrics recorded yet.</li>') + '</ul>'
      );
    });
    document.getElementById('cardZeroSearches')?.addEventListener('click', () => {
      document.querySelector('.p-tab[data-tab="tabSearches"]')?.click();
    });

    // Global Esc
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        if (exportDropdown?.classList.contains('open')) {
          exportDropdown.classList.remove('open');
          exportBtn?.setAttribute('aria-expanded', 'false');
        }
        if (drilldownModal?.classList.contains('open')) {
          closeDrilldown();
        }
      }
    });

    // Auto-pulse polling
    function startPolling() {
      if (pollTimer) clearInterval(pollTimer);
      if (pollIntervalMs <= 0) return;
      pollTimer = setInterval(() => {
        if (!document.hidden && currentToken) {
          fetchApi('realtime', '', { skipCache: true }).then(renderRealtime).catch(() => {});
        }
      }, pollIntervalMs);
    }
    selectAutoPulse?.addEventListener('change', () => {
      pollIntervalMs = parseInt(selectAutoPulse.value, 10) || 0;
      startPolling();
      showToast(pollIntervalMs > 0 ? 'Auto-Pulse: ' + (pollIntervalMs / 1000) + 's' : 'Auto-Pulse paused');
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && currentToken && pollIntervalMs > 0) {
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
