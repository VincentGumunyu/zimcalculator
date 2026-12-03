/**
 * Safe, non-throwing access to browser storage.
 *
 * `localStorage` and `sessionStorage` throw in several real situations:
 * Safari private browsing, storage disabled by the user, or a full quota. Every
 * access in the application goes through this module so a storage failure
 * degrades to "not persisted" instead of breaking a screen.
 */

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type StorageAvailability = 'available' | 'unavailable';

function detectWebStorage(kind: 'localStorage' | 'sessionStorage'): KeyValueStorage | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const storage = window[kind];
    const probe = '__zimcalculator_probe__';
    storage.setItem(probe, '1');
    storage.removeItem(probe);
    return storage;
  } catch {
    return null;
  }
}

/**
 * Returns `localStorage` when it can actually be written to, otherwise `null`.
 * Callers must treat `null` as "persistence is unavailable", never as an error.
 */
export function getLocalStorage(): KeyValueStorage | null {
  return detectWebStorage('localStorage');
}

export function isStorageAvailable(): boolean {
  return getLocalStorage() !== null;
}

/** Reads and JSON-parses a value, returning `null` for missing or corrupt data. */
export function readJson<T>(storage: KeyValueStorage, key: string): T | null {
  try {
    const raw = storage.getItem(key);
    if (raw === null) {
      return null;
    }
    return JSON.parse(raw) as T;
  } catch {
    // Corrupt payloads are dropped rather than surfaced: the user should never
    // see a parse error from their own device storage.
    return null;
  }
}

/** Serialises a value, reporting whether the write actually succeeded. */
export function writeJson(storage: KeyValueStorage, key: string, value: unknown): boolean {
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
