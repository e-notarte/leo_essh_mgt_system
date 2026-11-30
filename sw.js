/* ==========================================================================
   LEO WORKSUITE - ESSH PWA SERVICE WORKER
   Auto-caching, Offline Resilience & Seamless Background Updating
   ========================================================================== */

const APP_VERSION = '1.0.7';
const RELEASE_NOTES = 'Keep the landing page visible until sign-in is requested.';
const CACHE_NAME = `rii-essh-cache-v${APP_VERSION}`;

const PRECACHE_ASSETS = [
  './',
  './index.html',
  './essh_mgt_system.html',
  './essh.html',
  './manifest.json',
  './update-manager.js',
  './essh-auth.js',
  './Leo_WorkSuite_Logo.png',
  './leo-icon-192.png',
  './leo-icon-512.png'
];

// 1. Cache files on first install; updates wait for the user's download choice.
self.addEventListener('install', (event) => {
  if (!self.registration.active) {
    event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_ASSETS)));
  }
});

// 2. Activate Event: Clean up outdated caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((name) => {
          if (name.startsWith('rii-essh-cache-') && name !== CACHE_NAME) {
            console.log('[ServiceWorker] Removing old cache version:', name);
            return caches.delete(name);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// 3. Fetch Event: Network-First for HTML/pages, Cache-First for static assets
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  // HTML page navigation: Try network first so user gets the latest code update immediately
  if (req.mode === 'navigate' || req.headers.get('accept')?.includes('text/html')) {
    event.respondWith(
      fetch(req)
        .then((networkRes) => {
          if (networkRes && networkRes.status === 200) {
            const clone = networkRes.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
          }
          return networkRes;
        })
        .catch(() => caches.match('./index.html').then((cached) => cached || caches.match(req)))
    );
    return;
  }

  // Static assets (images, icons, styles, fonts): Cache-first with network fallback
  event.respondWith(
    caches.match(req).then((cachedRes) => {
      if (cachedRes) return cachedRes;

      return fetch(req).then((networkRes) => {
        if (networkRes && networkRes.status === 200) {
          const clone = networkRes.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
        }
        return networkRes;
      }).catch((err) => {
        console.warn('[ServiceWorker] Fetch failed for:', req.url);
        return caches.match(req);
      });
    })
  );
});

// 4. Message Event: Expose release metadata and activate only on user request.
self.addEventListener('message', (event) => {
  if (event.data && event.data.action === 'GET_RELEASE_INFO' && event.ports && event.ports[0]) {
    event.ports[0].postMessage({
      type: 'RELEASE_INFO',
      version: APP_VERSION,
      releaseNotes: RELEASE_NOTES
    });
  } else if (event.data && event.data.action === 'DOWNLOAD_AND_INSTALL' && event.ports && event.ports[0]) {
    const replyPort = event.ports[0];
    event.waitUntil(
      caches.open(CACHE_NAME)
        .then((cache) => cache.addAll(PRECACHE_ASSETS))
        .then(() => self.skipWaiting())
        .then(() => replyPort.postMessage({ type: 'UPDATE_READY' }))
        .catch((error) => {
          console.warn('[ServiceWorker] Update download failed:', error);
          replyPort.postMessage({
            type: 'UPDATE_FAILED',
            message: 'One or more app files could not be downloaded.'
          });
        })
    );
  }
});
