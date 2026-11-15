/*
  The service worker for the installable build.

  A phone is a **client** to a Studio running on a computer, so this worker does exactly one
  job: keep the last good shell so the app opens when the host is unreachable, and say so.

  Deliberately absent:
  - **No `/api` caching.** Chat, mail, activity and model data must never be written to a cache
    that outlives the request — that is the local-first promise, and a cache is exactly the
    "data at rest outside the Studio" this build refuses.
  - **No precache list.** The Vite build's asset names are hashed; a hand-maintained list would
    drift. The shell is cached on the first successful navigation instead.
  - **No background sync, no push.** Neither exists in the product yet.
*/

const SHELL_CACHE = 'lofi-shell-v1';
const SHELL_KEY = '/index.html';

/** What an unreachable host looks like, in the app's own words rather than the browser's. */
const OFFLINE_HTML = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Host unreachable — LoFi AI Studio</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0a0b10;color:#e8e9f0;font:15px/1.55 system-ui,sans-serif;padding:24px}
main{max-width:420px}h1{font-size:18px;margin:0 0 8px}p{margin:0 0 12px;color:#a9adc1}code{background:#161826;padding:2px 6px;border-radius:6px}</style>
</head><body><main>
<h1>This device cannot reach your Studio</h1>
<p>The Studio runs on your computer. Make sure it is running in LAN mode
(<code>LOFIAISTUDIO_LAN=1</code>), that this device is on the same network, and that you paired it.</p>
<p>Nothing is cached from your Studio: this screen comes from the app shell only.</p>
</main></body></html>`;

self.addEventListener('install', () => {
  // Take over as soon as the new worker is ready; there is no user-visible update prompt yet.
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((key) => key !== SHELL_CACHE).map((key) => caches.delete(key)));
      await self.clients.claim();
    })(),
  );
});

/** True for anything this worker must never touch. */
function isBypassed(url) {
  return url.pathname.startsWith('/api') || url.pathname === '/ws' || url.pathname === '/health';
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin || isBypassed(url)) return;

  // Navigations: the network is the source of truth, so a new build is never hidden behind a
  // stale shell. The cache answers only when the host cannot be reached.
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          const cache = await caches.open(SHELL_CACHE);
          await cache.put(SHELL_KEY, response.clone());
          return response;
        } catch {
          const cached = await caches.match(SHELL_KEY);
          return (
            cached ??
            new Response(OFFLINE_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8' }, status: 503 })
          );
        }
      })(),
    );
    return;
  }

  // Hashed assets are immutable, so cache-first is correct for them and saves a round trip on
  // a phone's network.
  if (
    url.pathname.startsWith('/assets/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname.startsWith('/decoders/')
  ) {
    event.respondWith(
      (async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response.ok) {
          const cache = await caches.open(SHELL_CACHE);
          await cache.put(request, response.clone());
        }
        return response;
      })(),
    );
  }
});
