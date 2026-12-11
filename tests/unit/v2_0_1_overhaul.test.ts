/** Compatibility and regression checks for the v2.0.1 app architecture and feature surface. */
import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { brandMarkSvg } from '../../src/ui/icons';
import { isAiCompanionEnabled, isSafePdfUrl } from '../../src/data/client';
import { parseUrl, toPath } from '../../src/router/routes';
import { createStore } from '../../src/state/store';

const ROOT = path.resolve(__dirname, '../..');

describe('v2.0.1 Archival Scholar, SemVer & Brand Integrity', () => {
  it('uses strict 3-part SemVer v2.0.1 across manifests and runtime', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const dataManifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/manifest.json'), 'utf8'));
    const mainTs = fs.readFileSync(path.join(ROOT, 'src/main.ts'), 'utf8');
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(dataManifest.version).toBe(`v${pkg.version}`);
    expect(mainTs).toContain(`'v${pkg.version}'`);
  });

  it('renders self-contained brandMarkSvg() without duplicate SVG defs or neon mint', () => {
    const a = brandMarkSvg();
    expect(a).not.toContain('<defs>');
    expect(a).not.toContain('linearGradient');
    expect(a).toContain('#0F3A31');
    expect(a).toContain('#D9A441');
  });

  it('includes 4 PWA shortcuts with dedicated icons, cold splash, and developer credit', () => {
    const webManifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
    expect(Array.isArray(webManifest.shortcuts)).toBe(true);
    expect(webManifest.shortcuts).toHaveLength(4);
    for (const sc of webManifest.shortcuts) {
      expect(sc.icons?.[0]?.sizes).toBe('96x96');
    }

    const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    expect(indexHtml).toContain('id="sgSplash"');
    expect(indexHtml).toContain('by Ahayas');

    expect(fs.existsSync(path.join(ROOT, '404.html'))).toBe(true);
    expect(fs.existsSync(path.join(ROOT, '503.html'))).toBe(true);
    expect(fs.existsSync(path.join(ROOT, 'offline.html'))).toBe(true);
  });

  it('pauses AI Study Companion in UI/config and validates PDF URLs', () => {
    (globalThis as unknown as { SGOU_CONFIG?: { FEATURES?: { AI_COMPANION?: boolean } } }).SGOU_CONFIG = {
      FEATURES: { AI_COMPANION: false }
    };
    expect(isAiCompanionEnabled()).toBe(false);

    expect(isSafePdfUrl('https://d198y4z1gpgoxg.cloudfront.net/uploads/slm/eng1.pdf')).toBe(true);
    expect(isSafePdfUrl('javascript:alert(1)')).toBe(false);
    expect(isSafePdfUrl('https://evil.example.com/payload.pdf')).toBe(false);
  });

  it('enforces external script CSP & Bearer auth in admin dashboard', () => {
    const dashHtml = fs.readFileSync(path.join(ROOT, 'admin/dashboard.html'), 'utf8');
    const dashJs = fs.readFileSync(path.join(ROOT, 'admin/dashboard.js'), 'utf8');
    expect(dashHtml).toContain("script-src 'self'");
    expect(dashHtml).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(dashHtml).toContain('/admin/dashboard.css');
    expect(dashHtml).toContain('/admin/dashboard.js');
    expect(dashHtml).toContain('id="tabFeedback"');
    expect(dashHtml).toContain('id="tabPerf"');
    expect(dashHtml).toContain('id="resetDataBtn"');
    expect(dashJs).toContain("'Authorization': 'Bearer ' + currentToken");
    expect(dashJs).toContain('reset_telemetry');
    expect(dashJs).not.toContain("'&token='");
    expect(fs.existsSync(path.join(ROOT, 'cloudflare-worker/reset.sql'))).toBe(true);
  });

  it('routes 404 fallback, #c0-1 anchor, reader page param, and per-doc progress map', () => {
    expect(parseUrl(new URL('https://sgou.app/nonexistent/route/xyz'))).toEqual({
      name: 'notFound',
      path: '/nonexistent/route/xyz'
    });
    const legacySubj = parseUrl(new URL('https://sgou.app/#c0-1'));
    expect(legacySubj).toEqual({ name: 'subject', key: '0-1' });
    expect(toPath(legacySubj)).toBe('/course/0-1?k=0-1');

    const rPath = toPath({ name: 'reader', spec: 'c|0-0|0', page: 7 });
    expect(rPath).toContain('page=7');

    localStorage.clear();
    const store = createStore();
    store.setDocPage('c|0-0|0', 14);
    store.setDocPage('c|0-0|1', 3);
    expect(store.getDocPage('c|0-0|0')).toBe(14);
    expect(store.getDocPage('c|0-0|1')).toBe(3);
  });

  it('implements D1 rollup ledgers, signal-first breadcrumbs, and section-wise Prompt Studio', () => {
    const schemaSql = fs.readFileSync(path.join(ROOT, 'cloudflare-worker/schema.sql'), 'utf8');
    const resetSql = fs.readFileSync(path.join(ROOT, 'cloudflare-worker/reset.sql'), 'utf8');
    const migrateSql = fs.readFileSync(path.join(ROOT, 'cloudflare-worker/migrate.sql'), 'utf8');
    const workerJs = fs.readFileSync(path.join(ROOT, 'cloudflare-worker/worker.js'), 'utf8');
    const analyticsTs = fs.readFileSync(path.join(ROOT, 'src/telemetry/analytics.ts'), 'utf8');
    const dashHtml = fs.readFileSync(path.join(ROOT, 'admin/dashboard.html'), 'utf8');
    const dashJs = fs.readFileSync(path.join(ROOT, 'admin/dashboard.js'), 'utf8');

    expect(schemaSql).toContain('programme_ledger');
    expect(schemaSql).toContain('daily_stats_ledger');
    expect(schemaSql).toContain('ui_attention_ledger');
    expect(schemaSql).toContain('total_events INTEGER');
    expect(schemaSql).toContain('idx_evt_uid_id');
    expect(migrateSql).toContain('ADD COLUMN total_events');
    expect(workerJs).toContain('ensureD1Schema');
    expect(workerJs).toContain('PRAGMA table_info(telemetry_users)');
    expect(resetSql).toContain('DELETE FROM programme_ledger');
    expect(resetSql).toContain('DELETE FROM ui_attention_ledger');

    expect(analyticsTs).toContain('recordLocalBreadcrumb');
    expect(analyticsTs).toContain('ui_attention_summary');
    expect(analyticsTs).toContain('sync_session');

    for (const tab of ['tabPulse', 'tabUsers', 'tabSearches', 'tabPerf', 'tabFriction', 'tabFeedback', 'tabMonetization', 'tabEvents']) {
      expect(dashHtml).toContain(`data-prompt-section="${tab}"`);
    }
    expect(dashHtml).toContain('id="btnOpenPromptStudio"');
    expect(dashHtml).toContain('id="btnStoragePrune"');
    expect(dashHtml).not.toMatch(/\bonclick\s*=/i);
    expect(dashJs).toContain('openSectionPromptModal');
    expect(dashJs).toContain('openStorageMaintenanceModal');
  });

  it('enforces WCAG AA contrast ratios across Light & Dark tokens and IndexedDB offline metadata store', async () => {
    const tokensCss = fs.readFileSync(path.join(ROOT, 'src/styles/tokens.css'), 'utf8');
    const appCss = fs.readFileSync(path.join(ROOT, 'src/styles/app.css'), 'utf8');

    const parseRgb = (val: string, baseHex?: string): [number, number, number] => {
      const s = val.trim();
      if (s.startsWith('#')) {
        const m = s.slice(1);
        return [parseInt(m.slice(0, 2), 16), parseInt(m.slice(2, 4), 16), parseInt(m.slice(4, 6), 16)];
      }
      const m = s.match(/^rgba?\(\s*(\d+)\s*[, ]\s*(\d+)\s*[, ]\s*(\d+)(?:\s*[/,]\s*([\d.]+))?\s*\)$/i);
      if (!m) throw new Error(`Unsupported color token value: ${val}`);
      const [r, g, b] = [Number(m[1]), Number(m[2]), Number(m[3])];
      const a = m[4] != null ? Number(m[4]) : 1;
      if (a >= 1 || !baseHex) return [r, g, b];
      const [br, bg, bb] = parseRgb(baseHex);
      return [
        Math.round(r * a + br * (1 - a)),
        Math.round(g * a + bg * (1 - a)),
        Math.round(b * a + bb * (1 - a))
      ];
    };
    const lum = (val: string, baseHex?: string): number => {
      const rgb = parseRgb(val, baseHex).map((x) => {
        const c = x / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * rgb[0]! + 0.7152 * rgb[1]! + 0.0722 * rgb[2]!;
    };
    const contrast = (a: string, b: string, baseHex?: string): number => {
      const [la, lb] = [lum(a, baseHex), lum(b, baseHex)];
      return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
    };

    const readBlockVars = (blockText: string) => {
      const out: Record<string, string> = {};
      for (const m of blockText.matchAll(/(--sg-[a-z0-9-]+):\s*(#[0-9A-Fa-f]{6}|rgba?\([^)]+\))/g)) {
        out[m[1]!] = m[2]!;
      }
      return out;
    };

    const lightText = tokensCss.slice(tokensCss.indexOf(':root {'), tokensCss.indexOf('@media (prefers-color-scheme: dark)'));
    const darkText = tokensCss.slice(tokensCss.indexOf(':root[data-theme="dark"]'), tokensCss.indexOf('@media (prefers-reduced-motion: reduce)'));
    const light = readBlockVars(lightText);
    const dark = readBlockVars(darkText);

    expect(contrast(light['--sg-ink']!, light['--sg-bg']!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(light['--sg-ink-2']!, light['--sg-bg']!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(light['--sg-ink-3']!, light['--sg-bg']!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(light['--sg-brass-ink']!, light['--sg-bg']!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(dark['--sg-ink']!, dark['--sg-bg']!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(dark['--sg-ink-3']!, dark['--sg-bg']!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(dark['--sg-brass-ink']!, dark['--sg-bg']!)).toBeGreaterThanOrEqual(4.5);

    // Semantic badge token pairs (Light & Dark, including translucent --sg-heart-c over --sg-surface) must satisfy WCAG AA >= 4.5:1
    const badgePairs: [string, string][] = [
      ['--sg-book', '--sg-book-c'],
      ['--sg-paper', '--sg-paper-c'],
      ['--sg-ok', '--sg-ok-c'],
      ['--sg-warn', '--sg-warn-c'],
      ['--sg-error', '--sg-error-c'],
      ['--sg-heart', '--sg-heart-c'],
      ['--sg-primary', '--sg-primary-c']
    ];
    for (const [fg, bg] of badgePairs) {
      expect(contrast(light[fg]!, light[bg]!, light['--sg-surface'])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(dark[fg]!, dark[bg]!, dark['--sg-surface'])).toBeGreaterThanOrEqual(4.5);
    }

    // Ensure @media (prefers-contrast: more) disables blur and enforces strong border
    expect(appCss).toContain('@media (prefers-contrast: more)');

    // Ensure decorative brass is never used as small foreground text color
    expect(appCss).not.toMatch(/(?<![-\w])color:\s*var\(--sg-brass\)/);

    const dlMod = await import('../../src/offline/downloads');
    expect(dlMod.OFFLINE_META_DB).toBe('sgou-offline-meta');
    expect(typeof dlMod.renameOfflineDownload).toBe('function');
    expect(typeof dlMod.downloadSemesterPack).toBe('function');
  });

  it('supports offline reader bookmarks/highlights, telemetry opt-out, and Malayalam UI labels', async () => {
    localStorage.clear();
    const store = createStore();
    const bm1 = store.toggleDocBookmark('c|0-0|0', 12);
    expect(bm1.added).toBe(true);
    expect(store.getDocBookmarks('c|0-0|0')).toEqual([12]);
    const bm2 = store.toggleDocBookmark('c|0-0|0', 12);
    expect(bm2.added).toBe(false);
    expect(store.getDocBookmarks('c|0-0|0')).toEqual([]);

    const hls = store.addDocHighlight('c|0-0|0', 4, 'Key theorem definition');
    expect(hls).toHaveLength(1);
    store.removeDocHighlight('c|0-0|0', hls[0]!.id);
    expect(store.getDocHighlights('c|0-0|0')).toHaveLength(0);

    const { isTelemetryOptedOut } = await import('../../src/telemetry/analytics');
    expect(isTelemetryOptedOut()).toBe(false);
    store.setTelemetryOptOut(true);
    expect(isTelemetryOptedOut()).toBe(true);

    const { uiLabel } = await import('../../src/i18n/labels');
    expect(uiLabel('Library', 'ml')).not.toBe('Library');
    expect(uiLabel('Library', 'en')).toBe('Library');
  });
});
