import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

/**
 * The service worker is plain JavaScript because browsers fetch it as a
 * standalone file. These tests execute that exact file in a small worker-like
 * sandbox, so the cache policy is checked against the shipped source rather
 * than a TypeScript copy that could drift.
 */

const ORIGIN = 'https://app.test';
const SW_SOURCE = readFileSync(resolve(process.cwd(), 'public/sw.js'), 'utf8');

interface FakeRequest {
  readonly url: string;
  readonly method: string;
  readonly mode: string;
  readonly headers: Headers;
}

interface FakeFetchEvent {
  readonly request: FakeRequest;
  readonly respondWith: ReturnType<typeof vi.fn>;
  readonly waitUntil: ReturnType<typeof vi.fn>;
}

function request(
  path: string,
  options: { readonly method?: string; readonly mode?: string; readonly authorization?: string } = {},
): FakeRequest {
  const method = options.method ?? 'GET';
  return {
    url: new URL(path, ORIGIN).href,
    method,
    mode: options.mode ?? 'cors',
    headers: new Headers(options.authorization ? { Authorization: options.authorization } : {}),
  };
}

function navigation(path: string): FakeRequest {
  return request(path, { mode: 'navigate' });
}

function basicResponse(body = 'ok', init: ResponseInit = {}): Response {
  const response = new Response(body, init);
  Object.defineProperty(response, 'type', { value: 'basic', configurable: true });
  return response;
}

class MemoryCache {
  private readonly entries = new Map<string, { readonly request: FakeRequest; readonly response: Response }>();

  async put(key: string | FakeRequest, response: Response): Promise<void> {
    const url = typeof key === 'string' ? new URL(key, ORIGIN).href : key.url;
    const storedRequest: FakeRequest =
      typeof key === 'string'
        ? { url, method: 'GET', mode: 'cors', headers: new Headers() }
        : key;
    this.entries.set(url, { request: storedRequest, response: response.clone() });
  }

  async match(key: string | FakeRequest): Promise<Response | undefined> {
    const url = typeof key === 'string' ? new URL(key, ORIGIN).href : key.url;
    return this.entries.get(url)?.response.clone();
  }

  async keys(): Promise<FakeRequest[]> {
    return [...this.entries.values()].map((entry) => entry.request);
  }
}

type FetchInput = string | { readonly url: string };

function inputUrl(input: FetchInput): string {
  return typeof input === 'string' ? input : input.url;
}

function createHarness(fetcher: (input: FetchInput) => Promise<Response>) {
  const listeners = new Map<string, ((event: unknown) => void)[]>();
  const cachesByName = new Map<string, MemoryCache>();

  const caches = {
    open: vi.fn(async (name: string) => {
      const existing = cachesByName.get(name);
      if (existing) {
        return existing;
      }
      const cache = new MemoryCache();
      cachesByName.set(name, cache);
      return cache;
    }),
    keys: vi.fn(async () => [...cachesByName.keys()]),
    delete: vi.fn(async (name: string) => {
      cachesByName.delete(name);
      return true;
    }),
    match: vi.fn(async () => undefined),
  };

  const self = {
    location: new URL(`${ORIGIN}/`),
    addEventListener: (type: string, listener: (event: unknown) => void) => {
      const current = listeners.get(type) ?? [];
      current.push(listener);
      listeners.set(type, current);
    },
  };

  const context = vm.createContext({
    self,
    caches,
    fetch: vi.fn(fetcher),
    Request,
    Response,
    Headers,
    URL,
    Promise,
    Set,
    Map,
    Error,
    TypeError,
    console,
  });

  vm.runInContext(SW_SOURCE, context, { filename: 'public/sw.js' });

  function dispatch(type: string, event: unknown): void {
    for (const listener of listeners.get(type) ?? []) {
      listener(event);
    }
  }

  async function install(): Promise<void> {
    let pending: Promise<unknown> | undefined;
    dispatch('install', {
      waitUntil: (promise: Promise<unknown>) => {
        pending = promise;
      },
    });
    await pending;
  }

  async function activate(): Promise<void> {
    let pending: Promise<unknown> | undefined;
    dispatch('activate', {
      waitUntil: (promise: Promise<unknown>) => {
        pending = promise;
      },
    });
    await pending;
  }

  function fetchEvent(fakeRequest: FakeRequest): FakeFetchEvent {
    const event: FakeFetchEvent = {
      request: fakeRequest,
      respondWith: vi.fn(),
      waitUntil: vi.fn(),
    };
    dispatch('fetch', event);
    return event;
  }

  async function responseFor(fakeRequest: FakeRequest): Promise<Response | undefined> {
    const event = fetchEvent(fakeRequest);
    const result = event.respondWith.mock.calls[0]?.[0] as Promise<Response> | Response | undefined;
    return await result;
  }

  async function cachedPaths(): Promise<string[]> {
    const cache = await caches.open('zimcalculator-shell-v1');
    return (await cache.keys()).map((entry) => new URL(entry.url).pathname);
  }

  return {
    caches,
    install,
    activate,
    fetchEvent,
    responseFor,
    cachedPaths,
    cache: async () => caches.open('zimcalculator-shell-v1'),
  };
}

const online = (input: FetchInput): Promise<Response> => {
  const url = new URL(inputUrl(input));
  if (url.pathname === '/' || url.pathname === '/calculator') {
    return Promise.resolve(
      basicResponse(
        '<!doctype html><link rel="stylesheet" href="/_next/static/chunks/app.css"><script src="/_next/static/chunks/app.js"></script>',
        { headers: { 'Content-Type': 'text/html' } },
      ),
    );
  }
  return Promise.resolve(basicResponse('asset'));
};

const offline = (): Promise<Response> => Promise.reject(new TypeError('offline'));

describe('service worker installation', () => {
  it('precaches the public shell, its hashed assets and the manifest', async () => {
    const worker = createHarness(online);

    await worker.install();

    const paths = await worker.cachedPaths();
    expect(paths).toEqual(
      expect.arrayContaining([
        '/',
        '/calculator',
        '/offline.html',
        '/manifest.webmanifest',
        '/favicon.ico',
        '/icons/icon-192x192.png',
        '/icons/icon-512x512.png',
        '/icons/maskable-512x512.png',
        '/icons/apple-touch-icon.png',
        '/_next/static/chunks/app.css',
        '/_next/static/chunks/app.js',
      ]),
    );
  });

  it('never precaches private, API or nonexistent legacy routes', async () => {
    const worker = createHarness(online);

    await worker.install();

    const paths = await worker.cachedPaths();
    expect(paths.some((path) => path.startsWith('/vault'))).toBe(false);
    expect(paths.some((path) => path.startsWith('/safety'))).toBe(false);
    expect(paths.some((path) => path.startsWith('/api'))).toBe(false);
    expect(paths).not.toContain('/emergency');
    expect(paths).not.toContain('/index.html');
  });

  it('removes older zimCalculator caches on activation but leaves others alone', async () => {
    const worker = createHarness(online);
    await worker.caches.open('zimcalculator-shell-v0');
    await worker.caches.open('unrelated-cache');

    await worker.activate();

    expect(worker.caches.delete).toHaveBeenCalledWith('zimcalculator-shell-v0');
    expect(worker.caches.delete).not.toHaveBeenCalledWith('unrelated-cache');
    expect(worker.caches.delete).not.toHaveBeenCalledWith('zimcalculator-shell-v1');
  });
});

describe('service worker cache policy', () => {
  it('never intercepts private-area or API requests', () => {
    const worker = createHarness(online);

    for (const path of ['/vault', '/vault/diary', '/safety', '/safety/notes', '/api', '/api/health']) {
      expect(worker.fetchEvent(request(path)).respondWith).not.toHaveBeenCalled();
    }
  });

  it('never intercepts the worker itself, non-GET requests or credentialed requests', () => {
    const worker = createHarness(online);

    expect(worker.fetchEvent(request('/sw.js')).respondWith).not.toHaveBeenCalled();
    expect(
      worker.fetchEvent(request('/', { method: 'POST' })).respondWith,
    ).not.toHaveBeenCalled();
    expect(
      worker.fetchEvent(request('/', { authorization: 'Bearer secret' })).respondWith,
    ).not.toHaveBeenCalled();
  });

  it('ignores cross-origin requests', () => {
    const worker = createHarness(online);
    const external = {
      url: 'https://example.com/app.js',
      method: 'GET',
      mode: 'cors',
      headers: new Headers(),
    };

    expect(worker.fetchEvent(external).respondWith).not.toHaveBeenCalled();
  });

  it('serves hashed static assets from the cache without a network call', async () => {
    const worker = createHarness(offline);
    const cache = await worker.cache();
    await cache.put(`${ORIGIN}/_next/static/chunks/app.js`, basicResponse('cached-script'));

    const response = await worker.responseFor(request('/_next/static/chunks/app.js'));

    expect(await response?.text()).toBe('cached-script');
  });

  it('does not store responses marked no-store', async () => {
    const worker = createHarness(() =>
      Promise.resolve(
        basicResponse('sensitive', { headers: { 'Cache-Control': 'no-store' } }),
      ),
    );

    const response = await worker.responseFor(request('/_next/static/chunks/app.js'));

    expect(await response?.text()).toBe('sensitive');
    expect(await worker.cachedPaths()).not.toContain('/_next/static/chunks/app.js');
  });
});

describe('service worker offline fallback', () => {
  it('returns the cached application shell when the network is unavailable', async () => {
    const worker = createHarness(offline);
    const cache = await worker.cache();
    await cache.put(`${ORIGIN}/`, basicResponse('<html>cached calculator shell</html>'));

    const response = await worker.responseFor(navigation('/'));

    expect(response?.status).toBe(200);
    expect(await response?.text()).toContain('cached calculator shell');
  });

  it('falls back to the calculator page when only that page was cached', async () => {
    const worker = createHarness(offline);
    const cache = await worker.cache();
    await cache.put(`${ORIGIN}/calculator`, basicResponse('<html>cached calculator route</html>'));

    const response = await worker.responseFor(navigation('/'));

    expect(await response?.text()).toContain('cached calculator route');
  });

  it('returns an honest offline page when no shell has been cached', async () => {
    const worker = createHarness(offline);

    const response = await worker.responseFor(navigation('/'));

    expect(response?.status).toBe(503);
    expect(response?.headers.get('cache-control')).toContain('no-store');
    expect(await response?.text()).toContain('zimCalculator is offline');
  });

  it('does not serve a cached public shell for a private route', async () => {
    const worker = createHarness(offline);

    const event = worker.fetchEvent(navigation('/vault'));

    expect(event.respondWith).not.toHaveBeenCalled();
  });
});
