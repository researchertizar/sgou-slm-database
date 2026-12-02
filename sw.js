// ============================================================================
// SGOU Scholar — Progressive Web App Service Worker
// Single source version injected at build time: __SGOU_APP_VERSION__
// ============================================================================

const APP_VERSION = '__SGOU_APP_VERSION__';
const CACHE = `sgou-shell-${APP_VERSION}`;
const OFFLINE_DOCS = 'sgou-offline-docs';
const BUILD_ASSETS = __SGOU_BUILD_ASSETS__;

const SHELL = Array.from(
  new Set([
    '/',
    '/index.html',
    '/manifest.json',
    '/assets/icons/icon-192.png?v=20261202_02',
    '/js/config.js',
    '/js/qrcode.min.js',
    '/js/theme-init.js',
    '/pdfjs/pdf.min.js',
    '/pdfjs/pdf.worker.min.js',
    '/data/manifest.json',
    ...BUILD_ASSETS
  ])
);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => Promise.all(SHELL.map((assetUrl) => cache.add(assetUrl).catch(() => undefined))))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== OFFLINE_DOCS).map((k) => caches.delete(k))))
      .then(() =>
        caches.open(CACHE).then((cache) => cache.match('/data/data.json').then((hit) => (hit ? undefined : cache.add('/data/data.json').catch(() => undefined))))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Never cache analytics or API calls (except offline PDF lookup on /api/download)
  if (
    (url.pathname.startsWith('/api/') && url.pathname !== '/api/download') ||
    url.hostname.includes('google-analytics.com') ||
    url.hostname.includes('googletagmanager.com')
  ) {
    return;
  }

  // Offline-saved PDFs take precedence when cached in sgou-offline-docs
  if (url.hostname === 'd198y4z1gpgoxg.cloudfront.net' || url.pathname === '/api/download') {
    const targetPdfUrl = url.pathname === '/api/download' ? url.searchParams.get('url') || req.url : req.url;
    event.respondWith(
      caches.open(OFFLINE_DOCS).then(async (cache) => {
        const hit = (await cache.match(targetPdfUrl)) || (await cache.match(req.url));
        if (hit) return hit;
        try {
          return await fetch(req);
        } catch {
          return new Response('Offline', { status: 503, statusText: 'Offline' });
        }
      })
    );
    return;
  }

  // Always check network first for manifest.json (root or Vite-hashed)
  if (url.pathname === '/manifest.json' || (url.pathname.startsWith('/assets/manifest-') && url.pathname.endsWith('.json'))) {
    event.respondWith(
      fetch(req, { cache: 'no-cache' }).catch(async () => (await caches.match(req)) || new Response('Offline', { status: 503 }))
    );
    return;
  }

  // Stale-while-revalidate for catalogue data
  if (url.pathname === '/data/data.json' || url.pathname === '/data/manifest.json') {
    event.respondWith(
      caches.open(CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        const network = fetch(req)
          .then((resp) => {
            if (resp.ok) void cache.put(req, resp.clone());
            return resp;
          })
          .catch(() => cached);
        return cached || (await network) || new Response('Offline', { status: 503 });
      })
    );
    return;
  }

  // Stale-while-revalidate for Google Fonts stylesheets & font files
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(
      caches.open(CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        const network = fetch(req)
          .then((resp) => {
            if (resp && (resp.ok || resp.type === 'opaque')) void cache.put(req, resp.clone());
            return resp;
          })
          .catch(() => cached);
        return cached || (await network) || new Response('Offline', { status: 503 });
      })
    );
    return;
  }

  // SPA navigation fallback (excluding admin & sitemaps)
  if (
    req.mode === 'navigate' &&
    !url.pathname.startsWith('/admin') &&
    !url.pathname.startsWith('/dashboard') &&
    !url.pathname.startsWith('/sitemaps')
  ) {
    event.respondWith(
      fetch(req).catch(async () => (await caches.match('/index.html')) || (await caches.match('/')) || new Response('Offline', { status: 503 }))
    );
    return;
  }

  // Cache-first for static app shell & assets with safe offline fallback
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(req).then(async (cached) => {
        if (cached) return cached;
        try {
          const resp = await fetch(req);
          if (resp.ok && (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/pdfjs/'))) {
            const copy = resp.clone();
            void caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return resp;
        } catch {
          return new Response('Offline', { status: 503, statusText: 'Offline' });
        }
      })
    );
  }
});
