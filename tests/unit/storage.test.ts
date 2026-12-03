import { describe, expect, it } from 'vitest';
import {
  getLocalStorage,
  isStorageAvailable,
  readJson,
  writeJson,
  type KeyValueStorage,
} from '@/lib/db/safeStorage';
import {
  filterValid,
  isBoolean,
  isCalculatorHistoryEntry,
  isFiniteNumber,
  isIsoTimestamp,
  isNonEmptyString,
  isPositiveInteger,
  isRecord,
  oneOf,
} from '@/lib/validation/guards';
import { classNames, createId, nowIso } from '@/lib/utils';

/** Minimal in-memory stand-in for `localStorage`. */
function createMemoryStorage(initial: Record<string, string> = {}): KeyValueStorage & {
  readonly entries: Map<string, string>;
} {
  const entries = new Map(Object.entries(initial));
  return {
    entries,
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => {
      entries.set(key, value);
    },
    removeItem: (key) => {
      entries.delete(key);
    },
  };
}

/** Storage that fails every write, like Safari private browsing. */
const rejectingStorage: KeyValueStorage = {
  getItem: () => null,
  setItem: () => {
    throw new Error('QuotaExceededError');
  },
  removeItem: () => {
    throw new Error('SecurityError');
  },
};

/**
 * Replaces `window.localStorage` for the duration of `run`, then restores the
 * real jsdom implementatio so the next test starts from a clean slate.
 */
function withWindowStorage(value: { readonly getter?: () => unknown; readonly value?: unknown }, run: () => void): void {
  const original = Object.getOwnPropertyDescriptor(window, 'localStorage');
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    ...(value.getter !== undefined ? { get: value.getter } : { value: value.value }),
  });
  try {
    run();
  } finally {
    if (original === undefined) {
      Reflect.deleteProperty(window, 'localStorage');
    } else {
      Object.defineProperty(window, 'localStorage', original);
    }
  }
}

describe('safeStorage', () => {
  it('returns localStorage when it can be written to', () => {
    expect(getLocalStorage()).not.toBeNull();
    expect(isStorageAvailable()).toBe(true);
    // The availability probe must not leave anything behind.
    expect(window.localStorage.length).toBe(0);
  });

  it('returns null when reading the storage property throws', () => {
    withWindowStorage(
      {
        getter: () => {
          throw new Error('SecurityError: storage is disabled');
        },
      },
      () => {
        expect(getLocalStorage()).toBeNull();
        expect(isStorageAvailable()).toBe(false);
      },
    );
  });

  it('returns null when writes are rejected, rather than trusting the API', () => {
    withWindowStorage({ value: rejectingStorage }, () => {
      expect(getLocalStorage()).toBeNull();
      expect(isStorageAvailable()).toBe(false);
    });
  });

  it('reads back JSON and treats a missing key as null', () => {
    const storage = createMemoryStorage({ present: JSON.stringify({ a: 1 }) });
    expect(readJson<{ a: number }>(storage, 'present')).toEqual({ a: 1 });
    expect(readJson<{ a: number }>(storage, 'absent')).toBeNull();
  });

  it('drops corrupt payloads instead of throwing at the user', () => {
    const storage = createMemoryStorage({ broken: '{not json' });
    expect(readJson<unknown>(storage, 'broken')).toBeNull();
  });

  it('reports whether a write succeeded', () => {
    const storage = createMemoryStorage();
    expect(writeJson(storage, 'key', { a: 1 })).toBe(true);
    expect(storage.entries.get('key')).toBe('{"a":1}');
    expect(writeJson(rejectingStorage, 'key', { a: 1 })).toBe(false);
  });
});

describe('guards', () => {
  it('recognises plain records but not arrays or null', () => {
    expect(isRecord({})).toBe(true);
    expect(isRecord([])).toBe(false);
    expect(isRecord(null)).toBe(false);
    expect(isRecord('object')).toBe(false);
  });

  it('requires non-empty strings', () => {
    expect(isNonEmptyString('a')).toBe(true);
    expect(isNonEmptyString('')).toBe(false);
    expect(isNonEmptyString(1)).toBe(false);
  });

  it('accepts only whole numbers above zero as identifiers and versions', () => {
    expect(isPositiveInteger(1)).toBe(true);
    expect(isPositiveInteger(0)).toBe(false);
    expect(isPositiveInteger(-1)).toBe(false);
    expect(isPositiveInteger(1.5)).toBe(false);
    expect(isPositiveInteger('1')).toBe(false);
    expect(isFiniteNumber(0)).toBe(true);
    expect(isFiniteNumber(Number.POSITIVE_INFINITY)).toBe(false);
    expect(isFiniteNumber(Number.NaN)).toBe(false);
  });

  it('accepts only parseable ISO timestamps', () => {
    expect(isIsoTimestamp('2026-01-02T03:04:05.000Z')).toBe(true);
    expect(isIsoTimestamp('not a date')).toBe(false);
    expect(isIsoTimestamp('')).toBe(false);
    expect(isIsoTimestamp(0)).toBe(false);
  });

  it('narrows a value to a known member of a set', () => {
    expect(oneOf('dark', ['system', 'light', 'dark'])).toBe(true);
    expect(oneOf('sepia', ['system', 'light', 'dark'])).toBe(false);
    expect(oneOf(true, ['system'])).toBe(false);
    expect(isBoolean(false)).toBe(true);
    expect(isBoolean('false')).toBe(false);
  });

  it('validates a stored history entry field by field', () => {
    const valid = {
      id: 'e1b1c0de-0000-4000-8000-000000000001',
      schemaVersion: 1,
      expression: '2+3×4',
      result: '14',
      value: '14',
      createdAt: '2026-01-02T03:04:05.000Z',
    };
    expect(isCalculatorHistoryEntry(valid)).toBe(true);

    // Each individual failure must be caught, so a partially written or
    // hand-edited record can never reach the UI.
    expect(isCalculatorHistoryEntry({ ...valid, id: '' })).toBe(false);
    expect(isCalculatorHistoryEntry({ ...valid, schemaVersion: 0 })).toBe(false);
    expect(isCalculatorHistoryEntry({ ...valid, expression: '' })).toBe(false);
    expect(isCalculatorHistoryEntry({ ...valid, result: null })).toBe(false);
    expect(isCalculatorHistoryEntry({ ...valid, value: 14 })).toBe(false);
    expect(isCalculatorHistoryEntry({ ...valid, createdAt: 'yesterday' })).toBe(false);
    expect(isCalculatorHistoryEntry(null)).toBe(false);
    expect(isCalculatorHistoryEntry([valid])).toBe(false);
    expect(isCalculatorHistoryEntry({ ...valid, injected: '<script>' })).toBe(true);
  });

  it('keeps only valid entries from an untrusted array', () => {
    const valid = {
      id: 'a',
      schemaVersion: 1,
      expression: '1+1',
      result: '2',
      value: '2',
      createdAt: '2026-01-02T03:04:05.000Z',
    };
    expect(filterValid([valid, { broken: true }, null, 'nope'], isCalculatorHistoryEntry)).toEqual([
      valid,
    ]);
    expect(filterValid('not an array', isCalculatorHistoryEntry)).toEqual([]);
    expect(filterValid({ 0: valid }, isCalculatorHistoryEntry)).toEqual([]);
  });
});

describe('utils', () => {
  it('creates UUID-shaped identifiers', () => {
    const id = createId();
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(createId()).not.toBe(id);
  });

  it('creates parseable ISO timestamps', () => {
    const timestamp = nowIso();
    expect(isIsoTimestamp(timestamp)).toBe(true);
    expect(new Date(timestamp).toISOString()).toBe(timestamp);
  });

  it('joins class names and drops falsy values', () => {
    expect(classNames('a', false, null, undefined, '', 'b')).toBe('a b');
    expect(classNames()).toBe('');
  });
});
