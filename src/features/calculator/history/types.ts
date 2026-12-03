import type { CalculatorHistoryEntry } from '@/types';

/** Storage key for calculator history. Versioned so migrations are possible. */
export const HISTORY_STORAGE_KEY = 'zimcalculator.calculator.history.v1';

/** Maximum number of entries kept. Older entries are dropped. */
export const HISTORY_LIMIT = 50;

/**
 * Persistence boundary for calculation history.
 *
 * The interface is async and storage-agnostic so the IndexedDB adapter added in
 * a later phase can replace the `localStorage` adapter without any change to
 * the components that consume it.
 */
export interface HistoryRepository {
  /** Newest first. Never throws: unreadable storage yields an empty list. */
  list(): Promise<CalculatorHistoryEntry[]>;
  /** Prepends an entry, trims to the limit and returns the new list. */
  append(entry: CalculatorHistoryEntry): Promise<CalculatorHistoryEntry[]>;
  /** Removes every entry. */
  clear(): Promise<void>;
  /**
   * `false` when the browser refused persistent storage (private mode, storage
   * disabled). The UI uses this to tell the user honestly that history will not
   * survive a reload.
   */
  isPersistent(): boolean;
}
