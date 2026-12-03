import { deleteIndexedDb, openIndexedDb, type KeyValueDb } from '@/lib/db/indexedDb';
import { getLocalStorage, readJson, writeJson, type KeyValueStorage } from '@/lib/db/safeStorage';
import { createId, nowIso } from '@/lib/utils';
import {
  filterValid,
  isEncryptedBytes,
  isEncryptedVaultRecord,
  isRecord,
} from '@/lib/validation/guards';
import { SCHEMA_VERSION, type EncryptedPayload, type EncryptedVaultRecord } from '@/types';
import { decryptBytes, decryptString, encryptBytes, encryptString } from './crypto';
import { DIARY_DRAFT_STORAGE_KEY } from './diary';
import {
  FILE_DB_NAME,
  FILE_STORE_NAME,
  PRIVATE_AREA_LOCK_STORAGE_KEY,
  VAULT_STORAGE_KEY,
} from './types';

/**
 * Storage for everything sealed behind the lock.
 *
 * A record keeps its routing fields (`id`, `kind`, timestamps) in the clear and
 * its contents sealed, which is what lets the vault list what exists without
 * unlocking anything. Each payload is bound to its own record through the
 * authenticated label `kind:id`, so a record cannot be moved to another kind or
 * relabelled to another id without the decryption failing.
 *
 * Nothing here throws for a storage failure. A write that did not happen
 * reports `null`, because telling the user their note was saved when it was not
 * would be worse than losing it.
 *
 * Files are the exception the record list cannot serve: an evidence video is
 * tens of megabytes and has to stay bytes, so it is sealed here and handed to
 * IndexedDB instead. The record list keeps the metadata and the blob store
 * keeps the ciphertext, under the same id, so listing the vault still never
 * reads a single file.
 */

export interface VaultWriteResult {
  readonly id: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface VaultStore {
  /** Decrypted values of one kind. Records that cannot be opened are skipped. */
  list<T>(kind: string): Promise<readonly T[]>;
  /** Seals and saves a value, creating the record when `id` is omitted. */
  put<T>(kind: string, value: T, id?: string): Promise<VaultWriteResult | null>;
  /** Deletes a record outright. Returns `false` when the delete was not durable. */
  remove(kind: string, id: string): Promise<boolean>;
  /**
   * Seals a string under the vault key for a record that carries its own
   * payload field (an alert's position, for example).
   */
  sealText(aad: string, value: string): Promise<EncryptedPayload>;
  /** Opens a payload sealed by `sealText`, or `null` when it cannot be opened. */
  openText(payload: EncryptedPayload): Promise<string | null>;
  /**
   * Seals the bytes of a file and stores them under `id`, outside the record
   * list. `aad` binds the bytes to that id, exactly as records are bound.
   * Returns `false` when the bytes did not reach storage.
   */
  putFile(id: string, bytes: ArrayBuffer, aad: string): Promise<boolean>;
  /** Opens bytes sealed by `putFile`, or `null` when they cannot be opened. */
  getFile(id: string, aad: string): Promise<ArrayBuffer | null>;
  /**
   * Deletes stored file bytes. `false` when a delete that had something to
   * erase could not be completed; `true` when there is nothing left to erase,
   * including on a device that never kept files at all.
   */
  removeFile(id: string): Promise<boolean>;
  /** `false` when the browser refuses persistent storage. */
  isPersistent(): boolean;
  /** `false` when this browser has nowhere to keep file bytes. */
  canStoreFiles(): boolean;
  /** Drops the in-memory record cache so the next read reflects actual storage. */
  invalidateCache(): void;
}

interface PersistedVault {
  readonly schemaVersion: number;
  readonly records: readonly EncryptedVaultRecord[];
}

export function createVaultStore(
  key: CryptoKey,
  storage: KeyValueStorage | null = getLocalStorage(),
  files: KeyValueDb | null = openIndexedDb(FILE_DB_NAME, FILE_STORE_NAME),
): VaultStore {
  // `null` means "not read yet"; the cache only ever mirrors what storage holds.
  let cache: EncryptedVaultRecord[] | null = null;

  function readAll(): EncryptedVaultRecord[] {
    if (cache !== null) {
      return cache;
    }
    if (storage === null) {
      cache = [];
      return cache;
    }
    const raw = readJson<unknown>(storage, VAULT_STORAGE_KEY);
    // A record that does not validate is dropped: decrypting a damaged record
    // with a guess would either fail silently or, worse, succeed wrongly.
    cache = isRecord(raw) ? filterValid(raw['records'], isEncryptedVaultRecord) : [];
    return cache;
  }

  function persist(records: readonly EncryptedVaultRecord[]): boolean {
    if (storage === null) {
      return false;
    }
    const payload: PersistedVault = { schemaVersion: SCHEMA_VERSION, records };
    const written = writeJson(storage, VAULT_STORAGE_KEY, payload);
    cache = written ? [...records] : null;
    return written;
  }

  /**
   * Opens one record.
   *
   * A record that fails to decrypt — after tampering, or because it was sealed
   * under a different vault key — is reported as absent. Its routing fields
   * stay on disk so the record is not lost if the right key ever comes back.
   */
  async function open<T>(record: EncryptedVaultRecord): Promise<T | null> {
    try {
      // Authenticate against the current routing identity rather than the label
      // that travelled inside the payload, so a record moved to another kind or
      // relabelled in storage is rejected instead of decrypted.
      const json = await decryptString(key, {
        ...record.encrypted,
        aad: `${record.kind}:${record.id}`,
      });
      return JSON.parse(json) as T;
    } catch {
      return null;
    }
  }

  return {
    async list<T>(kind: string): Promise<readonly T[]> {
      const records = readAll().filter((record) => record.kind === kind && record.deletedAt === null);
      const values: T[] = [];
      for (const record of records) {
        const value = await open<T>(record);
        if (value !== null) {
          values.push(value);
        }
      }
      return values;
    },

    async put<T>(kind: string, value: T, id?: string): Promise<VaultWriteResult | null> {
      const records = readAll();
      const existing = records.find((record) => record.kind === kind && record.id === id);
      const recordId = existing?.id ?? id ?? createId();
      const now = nowIso();

      const record: EncryptedVaultRecord = {
        id: recordId,
        schemaVersion: SCHEMA_VERSION,
        kind,
        encrypted: await encryptString(key, JSON.stringify(value), `${kind}:${recordId}`),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        deletedAt: null,
      };

      const next = [...records.filter((candidate) => !(candidate.kind === kind && candidate.id === recordId)), record];
      if (!persist(next)) {
        return null;
      }
      return { id: recordId, createdAt: record.createdAt, updatedAt: record.updatedAt };
    },

    async remove(kind: string, id: string): Promise<boolean> {
      const records = readAll();
      return persist(records.filter((record) => !(record.kind === kind && record.id === id)));
    },

    async sealText(aad: string, value: string): Promise<EncryptedPayload> {
      return encryptString(key, value, aad);
    },

    async openText(payload: EncryptedPayload): Promise<string | null> {
      try {
        return await decryptString(key, payload);
      } catch {
        return null;
      }
    },

    async putFile(id: string, bytes: ArrayBuffer, aad: string): Promise<boolean> {
      if (files === null) {
        return false;
      }
      try {
        return await files.put(id, await encryptBytes(key, bytes, aad));
      } catch {
        return false;
      }
    },

    async getFile(id: string, aad: string): Promise<ArrayBuffer | null> {
      if (files === null) {
        return null;
      }
      try {
        const record = await files.get<unknown>(id);
        // A blob that does not validate is dropped rather than opened with a
        // guess, and the label comes from the caller rather than from the
        // record, so a file moved to another id fails to open instead of
        // being served under the wrong name.
        if (!isEncryptedBytes(record)) {
          return null;
        }
        return await decryptBytes(key, { ...record, aad });
      } catch {
        return null;
      }
    },

    async removeFile(id: string): Promise<boolean> {
      if (files === null) {
        // No file store means no file bytes ever existed on this device, so
        // there is nothing left to erase.
        return true;
      }
      return files.remove(id);
    },

    isPersistent(): boolean {
      return storage !== null;
    },

    canStoreFiles(): boolean {
      return files !== null;
    },

    invalidateCache(): void {
      cache = null;
    },
  };
}

export type VaultWipePart = 'records' | 'draft' | 'files' | 'lock';

export interface VaultWipeResult {
  /** `true` only when every storage target was verified erased. */
  readonly ok: boolean;
  readonly recordsRemoved: boolean;
  readonly draftRemoved: boolean;
  readonly filesRemoved: boolean;
  readonly lockRemoved: boolean;
  readonly failedParts: readonly VaultWipePart[];
}

export interface WipeAllVaultDataOptions {
  readonly storage?: KeyValueStorage | null;
  readonly files?: KeyValueDb | null;
  /** Override for IndexedDB database deletion in tests. */
  readonly deleteFileDatabase?: () => Promise<boolean>;
  /** Called only when every data target has been erased, to clear cached lock state. */
  readonly clearLockCache?: () => void;
}

function removeStorageKeyVerified(storage: KeyValueStorage | null, key: string): boolean {
  if (storage === null) {
    // Storage is unavailable on this device, so nothing could be stored under `key`.
    return true;
  }
  try {
    storage.removeItem(key);
    return storage.getItem(key) === null;
  } catch {
    return false;
  }
}

async function clearFileStore(
  files: KeyValueDb | null,
  deleteFileDatabase?: () => Promise<boolean>,
): Promise<boolean> {
  if (files !== null) {
    let cleared = false;
    if (typeof files.clear === 'function') {
      cleared = await files.clear();
    } else {
      const ids = await files.keys();
      cleared = true;
      for (const id of ids) {
        if (!(await files.remove(id))) {
          cleared = false;
        }
      }
    }
    if (!cleared) {
      return false;
    }
    const remaining = await files.keys();
    if (remaining.length > 0) {
      return false;
    }
  }

  if (deleteFileDatabase !== undefined) {
    return deleteFileDatabase();
  }
  if (files === null) {
    return typeof indexedDB === 'undefined' ? true : deleteIndexedDb(FILE_DB_NAME);
  }
  return true;
}

/**
 * Permanently erases all vault data on this device: encrypted records,
 * encrypted diary draft, IndexedDB evidence file store, and the PIN lock.
 *
 * Data is erased before the lock envelope so a partial failure never leaves
 * the user believing everything was destroyed while encrypted blobs remain.
 */
export async function wipeAllVaultData(
  options: WipeAllVaultDataOptions = {},
): Promise<VaultWipeResult> {
  const storage = options.storage !== undefined ? options.storage : getLocalStorage();
  const hasExplicitFiles = options.files !== undefined;
  const files = hasExplicitFiles ? options.files : openIndexedDb(FILE_DB_NAME, FILE_STORE_NAME);

  const recordsRemoved = removeStorageKeyVerified(storage, VAULT_STORAGE_KEY);
  const draftRemoved = removeStorageKeyVerified(storage, DIARY_DRAFT_STORAGE_KEY);
  const filesRemoved = await clearFileStore(
    files ?? null,
    options.deleteFileDatabase ??
      (hasExplicitFiles ? undefined : () => deleteIndexedDb(FILE_DB_NAME)),
  );

  const failedParts: VaultWipePart[] = [];
  if (!recordsRemoved) {
    failedParts.push('records');
  }
  if (!draftRemoved) {
    failedParts.push('draft');
  }
  if (!filesRemoved) {
    failedParts.push('files');
  }

  // Only remove the lock once all vault data targets succeeded; otherwise keep
  // the session intact so the caller can show an honest partial-failure alert.
  let lockRemoved = false;
  if (failedParts.length === 0) {
    lockRemoved = removeStorageKeyVerified(storage, PRIVATE_AREA_LOCK_STORAGE_KEY);
    if (lockRemoved) {
      options.clearLockCache?.();
    } else {
      failedParts.push('lock');
    }
  }

  return {
    ok: failedParts.length === 0,
    recordsRemoved,
    draftRemoved,
    filesRemoved,
    lockRemoved,
    failedParts,
  };
}
