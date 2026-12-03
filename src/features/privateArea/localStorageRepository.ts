import { getLocalStorage, readJson, writeJson, type KeyValueStorage } from '@/lib/db/safeStorage';
import { isPrivateAreaLockEnvelope } from '@/lib/validation/guards';
import type { PrivateAreaLockEnvelope } from '@/types';
import { PRIVATE_AREA_LOCK_STORAGE_KEY, type PrivateAreaLockRepository } from './types';

/**
 * `localStorage` backed storage for the lock envelope.
 *
 * The envelope is only a salt, public key-derivation parameters and a sealed
 * verifier, so it is not itself sensitive. It lives in `localStorage` because
 * the lock has to be readable before the private area is unlocked, and because
 * a synchronous read keeps the "is anything enrolled?" answer out of the
 * render path in a way an asynchronous store could not.
 *
 * Encrypted *content* records belong in IndexedDB, not here.
 */
export function createLocalStorageLockRepository(
  storage: KeyValueStorage | null = getLocalStorage(),
): PrivateAreaLockRepository {
  // `undefined` means "not read yet"; `null` means "read, and nothing enrolled".
  let cache: PrivateAreaLockEnvelope | null | undefined;

  function load(): PrivateAreaLockEnvelope | null {
    if (cache !== undefined) {
      return cache;
    }
    if (storage === null) {
      cache = null;
      return cache;
    }
    const raw = readJson<unknown>(storage, PRIVATE_AREA_LOCK_STORAGE_KEY);
    // Anything that does not validate is treated as "no lock enrolled": a
    // damaged envelope must close the area, never open it.
    cache = isPrivateAreaLockEnvelope(raw) ? raw : null;
    return cache;
  }

  return {
    load,

    save(envelope: PrivateAreaLockEnvelope): boolean {
      if (storage === null) {
        return false;
      }
      const written = writeJson(storage, PRIVATE_AREA_LOCK_STORAGE_KEY, envelope);
      if (written) {
        cache = envelope;
      }
      return written;
    },

    clear(): void {
      cache = null;
      if (storage === null) {
        return;
      }
      try {
        storage.removeItem(PRIVATE_AREA_LOCK_STORAGE_KEY);
      } catch {
        // Removing an already-absent key is not a failure worth surfacing.
      }
    },

    isPersistent(): boolean {
      return storage !== null;
    },
  };
}
