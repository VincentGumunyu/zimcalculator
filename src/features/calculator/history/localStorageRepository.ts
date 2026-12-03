import { getLocalStorage, readJson, writeJson, type KeyValueStorage } from '@/lib/db/safeStorage';
import { filterValid, isCalculatorHistoryEntry } from '@/lib/validation/guards';
import type { CalculatorHistoryEntry } from '@/types';
import { HISTORY_LIMIT, HISTORY_STORAGE_KEY, type HistoryRepository } from './types';

/**
 * `localStorage` backed calculator history.
 *
 * Calculator history contains no personal information, so it is the only record
 * type in the application that is persisted unencrypted. Every read is
 * validated, and a corrupt payload is discarded rather than shown.
 */
export function createLocalStorageHistoryRepository(
  storage: KeyValueStorage | null = getLocalStorage(),
): HistoryRepository {
  let cache: CalculatorHistoryEntry[] | null = null;

  function read(): CalculatorHistoryEntry[] {
    if (cache !== null) {
      return cache;
    }
    if (storage === null) {
      cache = [];
      return cache;
    }
    const raw = readJson<unknown>(storage, HISTORY_STORAGE_KEY);
    cache = filterValid(raw, isCalculatorHistoryEntry).slice(0, HISTORY_LIMIT);
    return cache;
  }

  function persist(entries: CalculatorHistoryEntry[]): void {
    cache = entries;
    if (storage !== null) {
      writeJson(storage, HISTORY_STORAGE_KEY, entries);
    }
  }

  return {
    async list(): Promise<CalculatorHistoryEntry[]> {
      return [...read()];
    },

    async append(entry: CalculatorHistoryEntry): Promise<CalculatorHistoryEntry[]> {
      const next = [entry, ...read()].slice(0, HISTORY_LIMIT);
      persist(next);
      return [...next];
    },

    async clear(): Promise<void> {
      persist([]);
      if (storage !== null) {
        try {
          storage.removeItem(HISTORY_STORAGE_KEY);
        } catch {
          // Removing an already-absent key is not an error worth surfacing.
        }
      }
    },

    isPersistent(): boolean {
      return storage !== null;
    },
  };
}
