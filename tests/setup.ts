import { webcrypto } from 'node:crypto';
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { FILE_DB_NAME } from '@/features/privateArea';

/**
 * Shared test environment.
 *
 * jsdom implements the DOM but not every browser API this application uses, so
 * the gaps are filled here rather than being stubbed inside individual tests.
 * Each polyfill is defensive and only installed when it is genuinely missing.
 */

/*
 * jsdom has no `SubtleCrypto`, which the private area needs for PBKDF2 and
 * AES-GCM. The real Node implementation is installed rather than a stub: a fake
 * would hide exactly the behaviour these tests exist to check, and a wrong code
 * has to fail to decrypt for real.
 */
if (typeof crypto === 'undefined' || typeof crypto.subtle === 'undefined') {
  try {
    Object.defineProperty(globalThis, 'crypto', {
      writable: true,
      configurable: true,
      value: webcrypto,
    });
  } catch {
    // If the environment refuses the swap, the private-area tests fail loudly
    // instead of passing against a stubbed cipher.
  }
}

/**
 * Drops the IndexedDB database between cases.
 *
 * `fake-indexeddb` keeps its data in memory for the whole worker, so without
 * this a file stored by one test would still be on the shelf in the next one.
 * The store closes its connection when the delete asks it to, so the delete is
 * never left blocked.
 */
function resetIndexedDb(): Promise<void> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const request = indexedDB.deleteDatabase(FILE_DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
    request.onblocked = () => resolve();
  });
}

afterEach(async () => {
  cleanup();
  window.localStorage.clear();
  await resetIndexedDb();
});

/*
 * jsdom has no `URL.createObjectURL`, which is how a decrypted image reaches an
 * `<img>`. The URLs are tracked so a test can assert one was revoked; nothing
 * else depends on what the string looks like beyond it being a blob URL.
 */
if (typeof URL.createObjectURL !== 'function') {
  const objects = new Map<string, Blob>();
  let next = 0;
  Object.defineProperty(URL, 'createObjectURL', {
    writable: true,
    value: (object: Blob): string => {
      next += 1;
      const url = `blob:zimcalculator/${next}`;
      objects.set(url, object);
      return url;
    },
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    writable: true,
    value: (url: string): void => {
      objects.delete(url);
    },
  });
}

if (typeof window.matchMedia !== 'function') {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }),
  });
}

if (typeof crypto.randomUUID !== 'function') {
  Object.defineProperty(crypto, 'randomUUID', {
    writable: true,
    value: () => {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
      bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
      return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0'))
        .join('')
        .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
    },
  });
}

if (typeof navigator.vibrate !== 'function') {
  Object.defineProperty(navigator, 'vibrate', {
    writable: true,
    value: vi.fn(() => true),
  });
}
