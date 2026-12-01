// ============================================================================
// SGOU Study — Progressive Web App Service Worker
// Single source version injected at build time: __SGOU_APP_VERSION__
// ============================================================================

const APP_VERSION = '__SGOU_APP_VERSION__';
const CACHE = `sgou-shell-${APP_VERSION}`;
const OFFLINE_DOCS = 'sgou-offline-docs';

const SHELL = [
  '/',
  '/index.html',
  '/manifest.json',
  '/assets/icons/icon-192.png?v=20260904_10',
  '/js/config.js',
  '/js/qrcode.min.js',
  '/pdfjs/pdf.min.js',
  '/pdfjs/pdf.worker.min.js',
  '/data/manifest.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== OFFLINE_DOCS).map((k) => caches.delete(k))))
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

  // Never cache analytics or API calls
  if (
    url.pathname.startsWith('/api/') ||
    url.hostname.includes('google-analytics.com') ||
    url.hostname.includes('googletagmanager.com')
  ) {
    return;
  }

  // Offline-saved PDFs take precedence when cached in sgou-offline-docs
  if (url.hostname === 'd198y4z1gpgoxg.cloudfront.net') {
    event.respondWith(
      caches.open(OFFLINE_DOCS).then(async (cache) => {
        const hit = await cache.match(req.url);
        return hit || fetch(req);
      })
    );
    return;
  }

  // Always check network first for manifest.json
  if (url.pathname === '/manifest.json') {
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

  // Cache-first for static app shell & assets
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(req).then(
        (cached) =>
          cached ||
          fetch(req).then((resp) => {
            if (resp.ok && (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/pdfjs/'))) {
              const copy = resp.clone();
              void caches.open(CACHE).then((c) => c.put(req, copy));
            }
            return resp;
          })
      )
    );
  }
});
