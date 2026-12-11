// ============================================================================
// SGOU Scholar — Progressive Web App Service Worker
// Single source version injected at build time: __SGOU_APP_VERSION__
// ============================================================================

const APP_VERSION = '__SGOU_APP_VERSION__';
const CACHE = `sgou-shell-${APP_VERSION}`;
const OFFLINE_DOCS = 'sgou-offline-docs';
const BUILD_ASSETS = __SGOU_BUILD_ASSETS__;
const PROXY_HOSTS = new Set([
  'd198y4z1gpgoxg.cloudfront.net',
  'sgou-pdf-proxy.researcher-tizar.workers.dev'
]);

const SHELL = Array.from(
  new Set([
    '/',
    '/index.html',
    '/404.html',
    '/503.html',
    '/offline.html',
    '/manifest.json',
    '/assets/icons/icon-192.png?v=20261203_01',
    '/assets/icons/icon-512.png?v=20261203_01',
    '/assets/icons/icon-maskable-512.png?v=20261203_01',
    '/assets/icons/favicon-32x32.png?v=20261203_01',
    '/assets/icons/icon.svg?v=20261203_01',
    '/assets/icons/shortcut-search.png?v=20261203_01',
    '/assets/icons/shortcut-books.png?v=20261203_01',
    '/assets/icons/shortcut-papers.png?v=20261203_01',
    '/assets/icons/shortcut-offline.png?v=20261203_01',
    '/js/config.js',
    '/js/qrcode.min.js',
    '/js/theme-init.js',
    '/pdfjs/pdf.min.js',
    '/pdfjs/pdf.worker.min.js',
    '/data/manifest.json',
    ...BUILD_ASSETS
  ])
);

const CRITICAL_SHELL = new Set(['/', '/index.html', '/manifest.json', '/offline.html', '/503.html', '/404.html', ...BUILD_ASSETS]);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      Promise.all(
        SHELL.map((assetUrl) =>
          cache.add(assetUrl).catch((err) => {
            if (CRITICAL_SHELL.has(assetUrl)) throw err;
          })
        )
      )
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== OFFLINE_DOCS).map((k) => caches.delete(k))))
      .then(() =>
        caches
          .open(CACHE)
          .then((cache) => cache.match('/data/data.json').then((hit) => (hit ? undefined : cache.add('/data/data.json').catch(() => undefined))))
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
  if (PROXY_HOSTS.has(url.hostname) || url.pathname === '/api/download') {
    const targetPdfUrl = url.searchParams.get('url') || req.url;
    const rangeHeader = req.headers.get('range');
    event.respondWith(
      caches.open(OFFLINE_DOCS).then(async (cache) => {
        const hit = (await cache.match(targetPdfUrl)) || (await cache.match(req.url));
        if (hit) {
          if (rangeHeader) {
            const m = /^bytes=(\d+)-(\d*)$/i.exec(rangeHeader.trim());
            if (m) {
              const buf = await hit.arrayBuffer();
              const total = buf.byteLength;
              const start = Math.min(Number(m[1]), Math.max(0, total - 1));
              const end = m[2] ? Math.min(Number(m[2]), total - 1) : total - 1;
              const headers = new Headers(hit.headers);
              headers.set('Content-Range', `bytes ${start}-${end}/${total}`);
              headers.set('Content-Length', String(end - start + 1));
              headers.set('Accept-Ranges', 'bytes');
              return new Response(buf.slice(start, end + 1), { status: 206, headers });
            }
          }
          return hit;
        }
        try {
          return await fetch(req);
        } catch {
          return new Response('Offline PDF unavailable', { status: 503, statusText: 'Offline' });
        }
      })
    );
    return;
  }

  // Always check network first for manifest.json (ignoring ?v= cache-busters offline)
  if (url.pathname === '/manifest.json' || (url.pathname.startsWith('/assets/manifest-') && url.pathname.endsWith('.json'))) {
    event.respondWith(
      fetch(req, { cache: 'no-cache' }).catch(async () => (await caches.match('/manifest.json', { ignoreSearch: true })) || new Response('Offline', { status: 503 }))
    );
    return;
  }

  // Stale-while-revalidate for catalogue & practice index metadata
  if (url.pathname === '/data/data.json' || url.pathname === '/data/manifest.json' || url.pathname === '/data/practice/index.json') {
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

  // Stale-while-revalidate for Google Fonts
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

  // SPA navigation fallback + branded 503 / Offline recovery (excluding admin & sitemaps)
  if (
    req.mode === 'navigate' &&
    !url.pathname.startsWith('/admin') &&
    !url.pathname.startsWith('/dashboard') &&
    !url.pathname.startsWith('/sitemaps')
  ) {
    event.respondWith(
      fetch(req)
        .then(async (resp) => {
          if (resp.status >= 500) {
            return (await caches.match('/503.html')) || (await caches.match('/index.html')) || resp;
          }
          return resp;
        })
        .catch(async () => (await caches.match('/index.html')) || (await caches.match('/offline.html')) || (await caches.match('/')) || new Response('Offline', { status: 503 }))
    );
    return;
  }

  // Cache-first for static app shell & assets (same-origin)
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req)
          .then((resp) => {
            if (resp && resp.ok && (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/pdfjs/') || url.pathname.startsWith('/js/') || url.pathname.startsWith('/data/practice/outline/') || url.pathname.startsWith('/data/practice/papers/'))) {
              const copy = resp.clone();
              void caches.open(CACHE).then((cache) => cache.put(req, copy));
            }
            return resp;
          })
          .catch(async () => {
            if (req.destination === 'document') {
              return (await caches.match('/offline.html')) || new Response('Offline', { status: 503 });
            }
            return new Response('Offline', { status: 503 });
          });
      })
    );
  }
});
