/**
 * A small key/value store on top of IndexedDB.
 *
 * `localStorage` holds the encrypted vault records, but it can only hold
 * strings and only a few megabytes of them, so the one thing that does not fit
 * — the bytes of an evidence file — is kept here instead, where a value is
 * stored with the structured clone algorithm and a video can be several dozen
 * megabytes.
 *
 * The same rule as `safeStorage` applies: nothing in this module throws for a
 * storage failure. Every method reports a miss as `null` and a failed write as
 * `false`, because a screen that says a file was saved when the browser refused
 * to save it is worse than one that admits the file is not there.
 */

export interface KeyValueDb {
  /** The stored value, or `null` when there is none or it cannot be read. */
  get<T>(id: string): Promise<T | null>;
  /** Stores a value. Returns `false` when the write did not reach the disk. */
  put<T>(id: string, value: T): Promise<boolean>;
  /** Deletes a value. Returns `false` when the delete was not durable. */
  remove(id: string): Promise<boolean>;
  /** Removes every entry in the store. Returns `false` when the wipe failed. */
  clear?(): Promise<boolean>;
  /** Every key in the store, for reporting what is kept where. */
  keys(): Promise<readonly string[]>;
}

/**
 * Open connections are cached per database, and dropped again when the
 * database is deleted or upgraded. Without the close handler a delete would
 * wait forever for a connection this module is holding open, which is exactly
 * what happens when a test wipes the store between cases.
 */
const connections = new Map<string, Promise<IDBDatabase>>();

function openDatabase(dbName: string, storeName: string): Promise<IDBDatabase> {
  const cached = connections.get(dbName);
  if (cached !== undefined) {
    return cached;
  }

  const opened = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(dbName, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(storeName)) {
        db.createObjectStore(storeName);
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        connections.delete(dbName);
      };
      resolve(db);
    };
    request.onerror = () => reject(request.error ?? new Error('indexedDB open failed'));
    request.onblocked = () => reject(new Error('indexedDB open blocked'));
  });

  // A failed open must not be remembered as a permanent failure: the next
  // attempt should be able to succeed.
  opened.catch(() => connections.delete(dbName));
  connections.set(dbName, opened);
  return opened;
}

/** The callback style IndexedDB uses, wrapped once so callers never see it. */
function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('indexedDB request failed'));
  });
}

function runTransaction(
  db: IDBDatabase,
  storeName: string,
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => void,
): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const transaction = db.transaction(storeName, mode);
    // Resolving on completion rather than on the request is what makes `true`
    // mean the value is actually on disk.
    transaction.oncomplete = () => resolve(true);
    transaction.onerror = () => resolve(false);
    transaction.onabort = () => resolve(false);
    work(transaction.objectStore(storeName));
  });
}

/**
 * Opens a store, or returns `null` when this browser has no IndexedDB.
 *
 * `null` is the whole "cannot keep files here" story for callers: they must
 * treat it as an unavailable capability, never as an error to report.
 */
export function openIndexedDb(dbName: string, storeName: string): KeyValueDb | null {
  if (typeof indexedDB === 'undefined') {
    return null;
  }

  async function withDb<T>(
    work: (db: IDBDatabase) => Promise<T>,
    fallback: T,
  ): Promise<T> {
    try {
      return await work(await openDatabase(dbName, storeName));
    } catch {
      return fallback;
    }
  }

  return {
    get<T>(id: string): Promise<T | null> {
      return withDb<T | null>(async (db) => {
        const transaction = db.transaction(storeName, 'readonly');
        const result = await requestResult(transaction.objectStore(storeName).get(id));
        return (result as T | undefined) ?? null;
      }, null);
    },

    put<T>(id: string, value: T): Promise<boolean> {
      return withDb<boolean>(
        (db) => runTransaction(db, storeName, 'readwrite', (store) => store.put(value, id)),
        false,
      );
    },

    remove(id: string): Promise<boolean> {
      return withDb<boolean>(
        (db) => runTransaction(db, storeName, 'readwrite', (store) => store.delete(id)),
        false,
      );
    },

    clear(): Promise<boolean> {
      return withDb<boolean>(
        (db) => runTransaction(db, storeName, 'readwrite', (store) => store.clear()),
        false,
      );
    },

    keys(): Promise<readonly string[]> {
      return withDb<readonly string[]>(async (db) => {
        const transaction = db.transaction(storeName, 'readonly');
        const result = await requestResult(transaction.objectStore(storeName).getAllKeys());
        return result.filter((key): key is string => typeof key === 'string');
      }, []);
    },
  };
}

/**
 * Deletes an entire IndexedDB database after closing any cached connection.
 *
 * Returns `true` when the database was deleted or when IndexedDB does not exist
 * in this environment; returns `false` if deletion errored or was blocked.
 */
export async function deleteIndexedDb(dbName: string): Promise<boolean> {
  if (typeof indexedDB === 'undefined') {
    return true;
  }

  const cached = connections.get(dbName);
  connections.delete(dbName);
  if (cached !== undefined) {
    try {
      const db = await cached;
      db.close();
    } catch {
      // Connection never opened cleanly; still proceed to delete the database.
    }
  }

  return new Promise<boolean>((resolve) => {
    try {
      const request = indexedDB.deleteDatabase(dbName);
      request.onsuccess = () => resolve(true);
      request.onerror = () => resolve(false);
      request.onblocked = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}
