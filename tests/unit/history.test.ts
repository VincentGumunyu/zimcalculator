import { describe, expect, it } from 'vitest';
import { evaluateExpression } from '@/features/calculator/engine';
import {
  createHistoryEntry,
  createLocalStorageHistoryRepository,
  HISTORY_LIMIT,
  HISTORY_STORAGE_KEY,
  type HistoryRepository,
} from '@/features/calculator/history';
import type { EvaluationEffect } from '@/features/calculator/model';
import type { KeyValueStorage } from '@/lib/db/safeStorage';
import { isCalculatorHistoryEntry } from '@/lib/validation/guards';
import { SCHEMA_VERSION, type CalculatorHistoryEntry } from '@/types';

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

/** Storage that accepts nothing, as in private browsing. */
const refusingStorage: KeyValueStorage = {
  getItem: () => null,
  setItem: () => {
    throw new Error('QuotaExceededError');
  },
  removeItem: () => {
    throw new Error('SecurityError');
  },
};

function entry(index: number): CalculatorHistoryEntry {
  return {
    id: `entry-${index}`,
    schemaVersion: SCHEMA_VERSION,
    expression: `1+${index}`,
    result: `${index + 1}`,
    value: `${index + 1}`,
    createdAt: new Date(1_700_000_000_000 + index * 1000).toISOString(),
  };
}

describe('history repository', () => {
  it('starts empty', async () => {
    const repository = createLocalStorageHistoryRepository(createMemoryStorage());
    await expect(repository.list()).resolves.toEqual([]);
  });

  it('prepends new entries, newest first', async () => {
    const repository = createLocalStorageHistoryRepository(createMemoryStorage());
    await repository.append(entry(1));
    const afterSecond = await repository.append(entry(2));

    expect(afterSecond.map((item) => item.id)).toEqual(['entry-2', 'entry-1']);
    await expect(repository.list()).resolves.toEqual(afterSecond);
  });

  it('returns copies, so a caller cannot mutate the stored list', async () => {
    const repository = createLocalStorageHistoryRepository(createMemoryStorage());
    await repository.append(entry(1));

    const first = await repository.list();
    first.pop();

    await expect(repository.list()).resolves.toHaveLength(1);
  });

  it('keeps only the most recent entries once the limit is reached', async () => {
    const repository = createLocalStorageHistoryRepository(createMemoryStorage());
    for (let index = 0; index < HISTORY_LIMIT + 5; index += 1) {
      await repository.append(entry(index));
    }

    const entries = await repository.list();
    expect(entries).toHaveLength(HISTORY_LIMIT);
    expect(entries[0]?.id).toBe(`entry-${HISTORY_LIMIT + 4}`);
    expect(entries.at(-1)?.id).toBe('entry-5');
  });

  it('persists across repository instances, as a reload would', async () => {
    const storage = createMemoryStorage();
    await createLocalStorageHistoryRepository(storage).append(entry(3));

    const reopened = createLocalStorageHistoryRepository(storage);
    await expect(reopened.list()).resolves.toEqual([entry(3)]);
  });

  it('clears both the cache and the stored payload', async () => {
    const storage = createMemoryStorage();
    const repository = createLocalStorageHistoryRepository(storage);
    await repository.append(entry(1));

    await repository.clear();

    await expect(repository.list()).resolves.toEqual([]);
    expect(storage.entries.has(HISTORY_STORAGE_KEY)).toBe(false);
  });

  it('discards a corrupt payload rather than showing it', async () => {
    const repository = createLocalStorageHistoryRepository(
      createMemoryStorage({ [HISTORY_STORAGE_KEY]: '{"entries":[]' }),
    );
    await expect(repository.list()).resolves.toEqual([]);
  });

  it('keeps the valid records from a partially corrupt payload', async () => {
    const storage = createMemoryStorage({
      [HISTORY_STORAGE_KEY]: JSON.stringify([
        entry(1),
        { id: 'tampered', expression: '9÷0' },
        null,
        entry(2),
      ]),
    });
    const repository = createLocalStorageHistoryRepository(storage);

    await expect(repository.list()).resolves.toEqual([entry(1), entry(2)]);
  });

  it('tells the caller when storage is unavailable instead of failing silently', async () => {
    const unavailable = createLocalStorageHistoryRepository(null);
    expect(unavailable.isPersistent()).toBe(false);
    // History still works for this session; it simply will not survive a reload.
    await expect(unavailable.append(entry(1))).resolves.toEqual([entry(1)]);
    await expect(unavailable.list()).resolves.toEqual([entry(1)]);
  });

  it('reports persistence only when it was handed a usable store', async () => {
    expect(createLocalStorageHistoryRepository(null).isPersistent()).toBe(false);
    expect(createLocalStorageHistoryRepository(createMemoryStorage()).isPersistent()).toBe(true);
  });

  it('absorbs a rejected write and keeps the entry in memory', async () => {
    // `createHistoryRepository()` only ever builds the adapter around a
    // probe-verified store (see `getLocalStorage`), so a store that starts
    // rejecting writes mid-session behaves here like any other injected store:
    // the failed write is absorbed by `writeJson` and the session keeps working.
    const refusing: HistoryRepository = createLocalStorageHistoryRepository(refusingStorage);

    await expect(refusing.append(entry(1))).resolves.toEqual([entry(1)]);
    await expect(refusing.append(entry(2))).resolves.toEqual([entry(2), entry(1)]);
    await expect(refusing.list()).resolves.toEqual([entry(2), entry(1)]);
    await expect(refusing.clear()).resolves.toBeUndefined();
    await expect(refusing.list()).resolves.toEqual([]);
  });
});

describe('createHistoryEntry', () => {
  it('builds a persistable entry from a completed evaluation', () => {
    const evaluation = evaluateExpression('2+3×4');
    if (!evaluation.ok) {
      throw new Error('Fixture must evaluate successfully.');
    }

    const effect: EvaluationEffect = {
      type: 'evaluated',
      expression: '2+3×4',
      result: evaluation.formatted,
      value: evaluation.canonical,
    };

    const created = createHistoryEntry(effect);

    expect(created).toMatchObject({
      schemaVersion: SCHEMA_VERSION,
      expression: '2+3×4',
      result: '14',
      value: '14',
    });
    // Everything written to storage must pass the same guard used to read it.
    expect(isCalculatorHistoryEntry(created)).toBe(true);
    expect(Number.isNaN(new Date(created.createdAt).getTime())).toBe(false);
  });

  it('gives every entry a distinct identifier', () => {
    const effect: EvaluationEffect = {
      type: 'evaluated',
      expression: '1+1',
      result: '2',
      value: '2',
    };
    expect(createHistoryEntry(effect).id).not.toBe(createHistoryEntry(effect).id);
  });
});
