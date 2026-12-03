import { describe, expect, it } from 'vitest';
import {
  DIARY_DRAFT_STORAGE_KEY,
  PRIVATE_AREA_LOCK_STORAGE_KEY,
  VAULT_STORAGE_KEY,
  createVaultKey,
  createVaultStore,
  fromBase64,
  toBase64,
  wipeAllVaultData,
} from '@/features/privateArea';
import type { KeyValueDb } from '@/lib/db/indexedDb';
import type { KeyValueStorage } from '@/lib/db/safeStorage';

/**
 * The sealed record store, against the real Web Crypto implementation.
 *
 * These tests write through the real encryption layer rather than mocking it: a
 * record that is stored must actually be unreadable in the clear, and a record
 * that is tampered with must actually fail to decrypt.
 */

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

/** Storage that accepts nothing, as in Safari private browsing. */
const rejectingStorage: KeyValueStorage = {
  getItem: () => null,
  setItem: () => {
    throw new Error('QuotaExceededError');
  },
  removeItem: () => {
    throw new Error('SecurityError');
  },
};

/** Storage that fails the first write then recovers, to prove the cache is not poisoned. */
function createFlakyStorage(): KeyValueStorage & { readonly entries: Map<string, string> } {
  const entries = new Map<string, string>();
  let failNextWrite = true;
  return {
    entries,
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => {
      if (failNextWrite) {
        failNextWrite = false;
        throw new Error('QuotaExceededError');
      }
      entries.set(key, value);
    },
    removeItem: (key) => {
      entries.delete(key);
    },
  };
}

/** Reads the persisted vault document so tests can tamper with raw storage. */
function readDocument(storage: KeyValueStorage): { records: Array<Record<string, unknown>> } {
  const raw = storage.getItem(VAULT_STORAGE_KEY);
  if (raw === null) {
    throw new Error('expected a persisted vault document');
  }
  return JSON.parse(raw) as { records: Array<Record<string, unknown>> };
}

describe('vault store', () => {
  it('stores a record and returns it', async () => {
    const storage = createMemoryStorage();
    const store = createVaultStore(await createVaultKey(), storage);

    const written = await store.put('note', { title: 'hello', body: 'world' });
    expect(written).not.toBeNull();

    await expect(store.list('note')).resolves.toEqual([{ title: 'hello', body: 'world' }]);
  });

  it('keeps routing fields in the clear but never the plaintext', async () => {
    const storage = createMemoryStorage();
    const store = createVaultStore(await createVaultKey(), storage);

    const secret = 'this must never appear unencrypted';
    await store.put('note', { body: secret }, 'rec-1');

    const raw = storage.getItem(VAULT_STORAGE_KEY);
    expect(raw).not.toBeNull();
    expect(raw).not.toContain(secret);

    const document = readDocument(storage);
    expect(document.records).toHaveLength(1);
    const record = document.records[0] as Record<string, unknown>;
    expect(record['kind']).toBe('note');
    expect(typeof record['id']).toBe('string');
    expect(typeof record['createdAt']).toBe('string');
    expect(record['deletedAt']).toBeNull();
    // The sealed payload must not expose the plaintext either.
    expect(JSON.stringify(record['encrypted'])).not.toContain(secret);
  });

  it('rejects a record relabelled to another kind', async () => {
    const storage = createMemoryStorage();
    const key = await createVaultKey();
    await createVaultStore(key, storage).put('note', { body: 'sealed' }, 'rec-1');

    const document = readDocument(storage);
    (document.records[0] as Record<string, unknown>)['kind'] = 'other';
    storage.setItem(VAULT_STORAGE_KEY, JSON.stringify(document));

    // The moved record no longer opens under the forged label, and it is gone
    // from its original kind because the routing field was rewritten.
    const fresh = createVaultStore(key, storage);
    await expect(fresh.list('other')).resolves.toEqual([]);
    await expect(fresh.list('note')).resolves.toEqual([]);
  });

  it('rejects a record whose id was changed after sealing', async () => {
    const storage = createMemoryStorage();
    const key = await createVaultKey();
    await createVaultStore(key, storage).put('note', { body: 'sealed' }, 'rec-1');

    const document = readDocument(storage);
    (document.records[0] as Record<string, unknown>)['id'] = 'rec-2';
    storage.setItem(VAULT_STORAGE_KEY, JSON.stringify(document));

    await expect(createVaultStore(key, storage).list('note')).resolves.toEqual([]);
  });

  it('skips a record whose ciphertext was tampered with', async () => {
    const storage = createMemoryStorage();
    const key = await createVaultKey();
    await createVaultStore(key, storage).put('note', { body: 'sealed' }, 'rec-1');

    const document = readDocument(storage);
    const encrypted = (document.records[0] as Record<string, unknown>)['encrypted'] as Record<string, unknown>;
    const bytes = fromBase64(encrypted['ciphertext'] as string);
    bytes[0] = (bytes[0] ?? 0) ^ 0xff;
    encrypted['ciphertext'] = toBase64(bytes);
    storage.setItem(VAULT_STORAGE_KEY, JSON.stringify(document));

    await expect(createVaultStore(key, storage).list('note')).resolves.toEqual([]);
  });

  it('skips a record whose iv was changed', async () => {
    const storage = createMemoryStorage();
    const key = await createVaultKey();
    await createVaultStore(key, storage).put('note', { body: 'sealed' }, 'rec-1');

    const document = readDocument(storage);
    const encrypted = (document.records[0] as Record<string, unknown>)['encrypted'] as Record<string, unknown>;
    encrypted['iv'] = toBase64(new Uint8Array(12));
    storage.setItem(VAULT_STORAGE_KEY, JSON.stringify(document));

    await expect(createVaultStore(key, storage).list('note')).resolves.toEqual([]);
  });

  it('returns nothing for a foreign key and never deletes the records', async () => {
    const storage = createMemoryStorage();
    const realKey = await createVaultKey();
    const store = createVaultStore(realKey, storage);
    await store.put('note', { body: 'sealed' }, 'rec-1');

    const foreign = createVaultStore(await createVaultKey(), storage);
    await expect(foreign.list('note')).resolves.toEqual([]);

    // The original store and a fresh store with the real key still read the record.
    await expect(store.list('note')).resolves.toEqual([{ body: 'sealed' }]);
    await expect(createVaultStore(realKey, storage).list('note')).resolves.toEqual([{ body: 'sealed' }]);
  });

  it('reports a failed write as null without poisoning later writes', async () => {
    const storage = createFlakyStorage();
    const store = createVaultStore(await createVaultKey(), storage);

    await expect(store.put('note', { body: 'first' })).resolves.toBeNull();

    const written = await store.put('note', { body: 'second' });
    expect(written).not.toBeNull();
    await expect(store.list('note')).resolves.toEqual([{ body: 'second' }]);
  });

  it('reports persistence accurately', async () => {
    const key = await createVaultKey();
    expect(createVaultStore(key, createMemoryStorage()).isPersistent()).toBe(true);
    expect(createVaultStore(key, null).isPersistent()).toBe(false);
  });

  it('seals and opens text, and refuses a mismatched label', async () => {
    const store = createVaultStore(await createVaultKey(), createMemoryStorage());

    const payload = await store.sealText('note:rec-1', '1.2345, 6.7890');
    await expect(store.openText(payload)).resolves.toBe('1.2345, 6.7890');

    // A different label fails authentication, so the payload cannot be moved.
    await expect(store.openText({ ...payload, aad: 'note:rec-2' })).resolves.toBeNull();
  });

  it('drops malformed records while keeping readable ones', async () => {
    const storage = createMemoryStorage();
    const key = await createVaultKey();
    await createVaultStore(key, storage).put('note', { body: 'valid' }, 'rec-1');

    const document = readDocument(storage);
    const records = document.records as unknown[];
    records.push({ id: 'broken', kind: 'note' });
    records.push('not even an object');
    storage.setItem(VAULT_STORAGE_KEY, JSON.stringify(document));

    await expect(createVaultStore(key, storage).list('note')).resolves.toEqual([{ body: 'valid' }]);
  });

  it('treats a corrupt vault document as empty', async () => {
    const storage = createMemoryStorage({ [VAULT_STORAGE_KEY]: 'not json {' });
    const store = createVaultStore(await createVaultKey(), storage);
    await expect(store.list('note')).resolves.toEqual([]);
  });

  it('rejects records with corrupted encryption metadata', async () => {
    const storage = createMemoryStorage();
    const key = await createVaultKey();
    await createVaultStore(key, storage).put('note', { body: 'valid' }, 'rec-1');

    const document = readDocument(storage);
    const encrypted = (document.records[0] as Record<string, unknown>)['encrypted'] as Record<string, unknown>;
    delete encrypted['iv'];
    storage.setItem(VAULT_STORAGE_KEY, JSON.stringify(document));

    await expect(createVaultStore(key, storage).list('note')).resolves.toEqual([]);
  });

  it('returns null on a refused write and false on a refused delete', async () => {
    const store = createVaultStore(await createVaultKey(), rejectingStorage);
    await expect(store.put('note', { body: 'x' })).resolves.toBeNull();
    await expect(store.remove('note', 'rec-1')).resolves.toBe(false);
  });

  it('updates a record in place for the same kind and id', async () => {
    const storage = createMemoryStorage();
    const store = createVaultStore(await createVaultKey(), storage);

    const first = await store.put('note', { body: 'one' }, 'rec-1');
    const second = await store.put('note', { body: 'two' }, 'rec-1');

    expect(second?.id).toBe('rec-1');
    expect(second?.createdAt).toBe(first?.createdAt);
    await expect(store.list('note')).resolves.toEqual([{ body: 'two' }]);
  });

  it('keeps the same id in two different kinds as separate records', async () => {
    const storage = createMemoryStorage();
    const store = createVaultStore(await createVaultKey(), storage);

    await store.put('note', { body: 'note body' }, 'rec-1');
    await store.put('contact', { body: 'contact body' }, 'rec-1');

    await expect(store.list('note')).resolves.toEqual([{ body: 'note body' }]);
    await expect(store.list('contact')).resolves.toEqual([{ body: 'contact body' }]);
  });
});

describe('wipeAllVaultData', () => {
  it('deletes encrypted records, diary drafts, IndexedDB files and the lock envelope', async () => {
    const storage = createMemoryStorage({
      [VAULT_STORAGE_KEY]: '{"schemaVersion":1,"records":[]}',
      [DIARY_DRAFT_STORAGE_KEY]: '{"version":1,"ciphertext":"x","iv":"y","aad":"diary-draft"}',
      [PRIVATE_AREA_LOCK_STORAGE_KEY]: '{"schemaVersion":1}',
    });
    const fileEntries = new Map<string, unknown>([['file-1', { encrypted: true }]]);
    const files: KeyValueDb = {
      async get<T>(id: string): Promise<T | null> {
        return (fileEntries.get(id) as T | undefined) ?? null;
      },
      async put<T>(id: string, value: T): Promise<boolean> {
        fileEntries.set(id, value);
        return true;
      },
      async remove(id: string): Promise<boolean> {
        fileEntries.delete(id);
        return true;
      },
      async clear(): Promise<boolean> {
        fileEntries.clear();
        return true;
      },
      async keys(): Promise<readonly string[]> {
        return [...fileEntries.keys()];
      },
    };

    let cacheCleared = false;
    const result = await wipeAllVaultData({
      storage,
      files,
      deleteFileDatabase: async () => true,
      clearLockCache: () => {
        cacheCleared = true;
      },
    });

    expect(result).toEqual({
      ok: true,
      recordsRemoved: true,
      draftRemoved: true,
      filesRemoved: true,
      lockRemoved: true,
      failedParts: [],
    });
    expect(cacheCleared).toBe(true);
    expect(storage.getItem(VAULT_STORAGE_KEY)).toBeNull();
    expect(storage.getItem(DIARY_DRAFT_STORAGE_KEY)).toBeNull();
    expect(storage.getItem(PRIVATE_AREA_LOCK_STORAGE_KEY)).toBeNull();
    expect(fileEntries.size).toBe(0);
  });

  it('reports partial failure honestly and does not remove the lock when files fail to erase', async () => {
    const storage = createMemoryStorage({
      [VAULT_STORAGE_KEY]: '{"schemaVersion":1,"records":[]}',
      [DIARY_DRAFT_STORAGE_KEY]: '{"version":1}',
      [PRIVATE_AREA_LOCK_STORAGE_KEY]: '{"schemaVersion":1}',
    });
    const refusingDb: KeyValueDb = {
      async get() {
        return null;
      },
      async put() {
        return false;
      },
      async remove() {
        return false;
      },
      async clear() {
        return false;
      },
      async keys() {
        return ['stuck-file'];
      },
    };

    const result = await wipeAllVaultData({
      storage,
      files: refusingDb,
      deleteFileDatabase: async () => false,
    });

    expect(result.ok).toBe(false);
    expect(result.filesRemoved).toBe(false);
    expect(result.lockRemoved).toBe(false);
    expect(result.failedParts).toEqual(['files']);
    expect(storage.getItem(PRIVATE_AREA_LOCK_STORAGE_KEY)).not.toBeNull();
  });
});