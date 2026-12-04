'use strict';

/*
 * zimCalculator offline shell.
 *
 * The worker deliberately knows only about the public calculator. Private-area
 * routes, the API and anything carrying credentials are left alone: those
 * requests never enter a cache, so decrypted diary entries, evidence files,
 * alert logs, PIN verifiers and vault keys cannot be replayed from disk.
 */

const CACHE_PREFIX = 'zimcalculator-';
const SHELL_CACHE = `${CACHE_PREFIX}shell-v1`;

const SHELL_PAGES = ['/', '/calculator'];

const SHELL_ASSETS = [
  '/offline.html',
  '/manifest.webmanifest',
  '/favicon.ico',
  '/icons/icon-192x192.png',
  '/icons/icon-512x512.png',
  '/icons/maskable-512x512.png',
  '/icons/apple-touch-icon.png',
];

/* Never cache these paths, or any path beneath them. */
const PRIVATE_PREFIXES = ['/vault', '/safety', '/api'];

/* Static assets are content-hashed by Next.js, so they can be cache-first. */
const STATIC_PREFIXES = ['/_next/static/', '/icons/'];
const STATIC_PATHS = new Set(['/manifest.webmanifest', '/favicon.ico', '/offline.html']);

const OFFLINE_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>zimCalculator is offline</title>
<style>
  :root { color-scheme: light dark; }
  body {
    margin: 0;
    min-height: 100vh;
    display: grid;
    place-items: center;
    padding: 24px;
    background: #f9f6f0;
    color: #1e1e24;
    font-family: Roboto, -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif;
  }
  main {
    max-width: 28rem;
    padding: 28px;
    border: 1px solid #e5dccd;
    border-radius: 24px;
    background: #ffffff;
    box-shadow: 0 24px 48px -24px rgb(74 44 90 / 0.35);
  }
  h1 { margin: 0 0 12px; font-size: 1.5rem; color: #4a2c5a; }
  p { margin: 0 0 20px; line-height: 1.5; }
  a {
    display: inline-flex;
    min-height: 44px;
    align-items: center;
    padding: 0 20px;
    border-radius: 16px;
    background: #4a2c5a;
    color: #ffffff;
    font-weight: 600;
    text-decoration: none;
  }
</style>
</head>
<body>
<main>
  <h1>zimCalculator is offline</h1>
  <p>The calculator could not load from this device's offline copy. Reconnect to the network and try again.</p>
  <a href="/">Try the calculator again</a>
</main>
</body>
</html>`;

function absoluteUrl(path) {
  return new URL(path, self.location.origin).href;
}

function isPrivatePath(pathname) {
  return PRIVATE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

function isStaticAsset(url) {
  return (
    STATIC_PREFIXES.some((prefix) => url.pathname.startsWith(prefix)) ||
    STATIC_PATHS.has(url.pathname)
  );
}

function isShellPage(url) {
  return SHELL_PAGES.includes(url.pathname);
}

function canStore(response) {
  if (!response || !response.ok || response.type !== 'basic') {
    return false;
  }
  const cacheControl = response.headers.get('cache-control') || '';
  return !/no-store/i.test(cacheControl);
}

async function store(cache, key, response) {
  if (!canStore(response)) {
    return;
  }
  try {
    await cache.put(key, response.clone());
  } catch {
    // A full or unavailable cache must never stop the page from loading.
  }
}

function extractPrecacheUrls(html) {
  const matches = html.match(/\/_next\/static\/[^"'\\\s<>]+/g) || [];
  return [...new Set(matches.map((match) => match.replace(/&amp;/g, '&')))];
}

async function precacheShell(cache) {
  // Individual failures are tolerated so one missing optional asset cannot
  // block installation of an otherwise usable calculator.
  await Promise.allSettled(
    SHELL_ASSETS.map(async (path) => {
      const response = await fetch(new Request(absoluteUrl(path), { cache: 'reload' }));
      await store(cache, absoluteUrl(path), response);
    }),
  );

  await Promise.allSettled(
    SHELL_PAGES.map(async (page) => {
      const response = await fetch(new Request(absoluteUrl(page), { cache: 'reload' }));
      await store(cache, absoluteUrl(page), response);

      if (!response.ok) {
        return;
      }

      const html = await response.text();
      const assets = extractPrecacheUrls(html);
      await Promise.allSettled(
        assets.map(async (assetPath) => {
          const assetResponse = await fetch(
            new Request(absoluteUrl(assetPath), { cache: 'reload' }),
          );
          await store(cache, absoluteUrl(assetPath), assetResponse);
        }),
      );
    }),
  );
}

async function networkFirstPage(request) {
  const cache = await caches.open(SHELL_CACHE);

  try {
    const response = await fetch(request);
    if (response.ok) {
      await store(cache, request, response);
      return response;
    }
  } catch {
    // Fall through to the cached shell.
  }

  const cached =
    (await cache.match(request)) ||
    (await cache.match(absoluteUrl('/calculator'))) ||
    (await cache.match(absoluteUrl('/'))) ||
    (await cache.match(absoluteUrl('/offline.html')));

  if (cached) {
    return cached;
  }

  return new Response(OFFLINE_HTML, {
    status: 503,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

async function cacheFirstStatic(request) {
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(request);
  if (cached) {
    return cached;
  }

  try {
    const response = await fetch(request);
    await store(cache, request, response);
    return response;
  } catch {
    return new Response('', {
      status: 504,
      statusText: 'Offline',
      headers: { 'Cache-Control': 'no-store' },
    });
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then(precacheShell)
      .then(() => {
        if (typeof self.skipWaiting === 'function') {
          return self.skipWaiting();
        }
      }),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name.startsWith(CACHE_PREFIX) && name !== SHELL_CACHE)
            .map((name) => caches.delete(name)),
        ),
      )
      .then(() => {
        if (self.clients && typeof self.clients.claim === 'function') {
          return self.clients.claim();
        }
      }),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  if (request.method !== 'GET') {
    return;
  }

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  if (url.pathname === '/sw.js' || isPrivatePath(url.pathname)) {
    return;
  }

  if (request.headers.get('authorization')) {
    return;
  }

  if (request.mode === 'navigate') {
    if (isShellPage(url)) {
      event.respondWith(networkFirstPage(request));
    }
    return;
  }

  if (isStaticAsset(url)) {
    event.respondWith(cacheFirstStatic(request));
  }
});
