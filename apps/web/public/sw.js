/*
 * NFR-04: keeps a copy of the app in the browser, so the register opens and sells with no internet.
 * - The page: fetched fresh when online, the saved copy when not.
 * - Scripts, styles, fonts (/assets/) and product photos: the saved copy, they never change.
 * - Everything else under /api/ always goes to the server. Sales waiting to be sent are kept by the app, not here.
 */
const CACHE = 'cafe-pos-app-v1';
const PAGE = '/';
const NETWORK_WAIT_MS = 4000;

/** The files the page needs: scripts and styles in the page, and fonts in the styles. */
async function filesFor(html, getText) {
  const files = new Set();
  for (const m of html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)) files.add(m[1]);
  for (const file of [...files]) {
    if (!file.endsWith('.css')) continue;
    const css = await getText(file);
    for (const m of css.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)) {
      const url = new URL(m[1], new URL(file, self.location.origin));
      if (url.origin === self.location.origin && url.pathname.startsWith('/assets/')) files.add(url.pathname);
    }
  }
  return [...files];
}

async function saveApp() {
  const cache = await caches.open(CACHE);
  const page = await fetch(PAGE, { cache: 'no-store' });
  if (!page.ok) throw new Error('Could not load the page');
  const html = await page.clone().text();
  const files = await filesFor(html, async (f) => (await fetch(f)).text());
  await cache.addAll(files);
  await cache.put(PAGE, page);
  // Remove files from older versions of the app.
  for (const request of await cache.keys()) {
    const path = new URL(request.url).pathname;
    if (path.startsWith('/assets/') && !files.includes(path)) await cache.delete(request);
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(saveApp().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) if (name !== CACHE) await caches.delete(name);
      await self.clients.claim();
    })(),
  );
});

/** The page from the network, or the saved copy if the network fails or is too slow. */
async function page(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await Promise.race([
      fetch(request),
      new Promise((_, reject) => setTimeout(() => reject(new Error('slow')), NETWORK_WAIT_MS)),
    ]);
    if (response.ok && (response.headers.get('Content-Type') ?? '').includes('text/html')) {
      await cache.put(PAGE, response.clone());
      // A new version of the app: save its files in the background.
      saveApp().catch(() => {});
    }
    return response;
  } catch {
    return (await cache.match(PAGE)) ?? offlineResponse();
  }
}

/** Saved copy first; otherwise fetch it and save it. */
async function savedFirst(request) {
  const cache = await caches.open(CACHE);
  const saved = await cache.match(request);
  if (saved) return saved;
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone());
    return response;
  } catch {
    return offlineResponse();
  }
}

function offlineResponse() {
  return new Response(JSON.stringify({ error: 'network' }), {
    status: 503,
    headers: { 'Content-Type': 'application/json', 'X-Offline': '1' },
  });
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith(page(request));
  } else if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/api/photos/')) {
    event.respondWith(savedFirst(request));
  }
});
