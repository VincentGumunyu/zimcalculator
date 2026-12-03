import { describe, expect, it } from 'vitest';
import {
  EVIDENCE_ITEM_KIND,
  MAX_EVIDENCE_FILE_BYTES,
  createEvidenceStore,
  createVaultKey,
  createVaultStore,
  validateEvidenceFile,
} from '@/features/privateArea';
import type { KeyValueDb } from '@/lib/db/indexedDb';
import type { KeyValueStorage } from '@/lib/db/safeStorage';
import { isEncryptedBytes } from '@/lib/validation/guards';
import { SCHEMA_VERSION, type EvidenceItem } from '@/types';

/**
 * The evidence vault, against the real cipher and a stand-in for IndexedDB.
 *
 * The two halves of a file are checked separately: that the metadata lands in
 * the encrypted record list, and that what reaches the blob store is
 * ciphertext rather than the bytes the user picked.
 */

function createMemoryStorage(): KeyValueStorage {
  const entries = new Map<string, string>();
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => {
      entries.set(key, value);
    },
    removeItem: (key) => {
      entries.delete(key);
    },
  };
}

/** The blob store, with its contents exposed so tests can look at the ciphertext. */
function createMemoryDb(): KeyValueDb & { readonly entries: Map<string, unknown> } {
  const entries = new Map<string, unknown>();
  return {
    entries,
    async get<T>(id: string): Promise<T | null> {
      return (entries.get(id) as T | undefined) ?? null;
    },
    async put<T>(id: string, value: T): Promise<boolean> {
      entries.set(id, value);
      return true;
    },
    async remove(id: string): Promise<boolean> {
      // IndexedDB treats deleting a missing key as a success, so this does too.
      entries.delete(id);
      return true;
    },
    async keys(): Promise<readonly string[]> {
      return [...entries.keys()];
    },
  };
}

function fileOf(name: string, type: string, body: string): File {
  return new File([body], name, { type });
}

function bytesOf(text: string): ArrayBuffer {
  const encoded = new TextEncoder().encode(text);
  const buffer = new ArrayBuffer(encoded.byteLength);
  new Uint8Array(buffer).set(encoded);
  return buffer;
}

async function createStore(missingFiles = false): Promise<{
  readonly evidence: ReturnType<typeof createEvidenceStore>;
  readonly db: ReturnType<typeof createMemoryDb>;
  readonly vault: ReturnType<typeof createVaultStore>;
}> {
  const db = createMemoryDb();
  const vault = createVaultStore(
    await createVaultKey(),
    createMemoryStorage(),
    missingFiles ? null : db,
  );
  return { evidence: createEvidenceStore(vault), db, vault };
}

describe('evidence store', () => {
  it('stores the metadata as a record and the bytes as ciphertext', async () => {
    const { evidence, db, vault } = await createStore();

    const item = await evidence.add(fileOf('Statement.png', 'image/png', 'the picture'));
    expect(item).not.toBeNull();
    expect(item?.name).toBe('Statement.png');
    expect(item?.mediaType).toBe('image/png');
    expect(item?.byteSize).toBe(11);

    // The shelf comes from the encrypted record list and reads the same file.
    await expect(vault.list(EVIDENCE_ITEM_KIND)).resolves.toEqual([item]);

    const stored = db.entries.get(item?.id ?? '');
    expect(isEncryptedBytes(stored)).toBe(true);
    // What is on disk is not what was picked: no plaintext survives the trip.
    const ciphertext = new Uint8Array((stored as { ciphertext: ArrayBuffer }).ciphertext);
    expect(new TextDecoder().decode(ciphertext)).not.toContain('the picture');
  });

  it('opens a stored file back into a blob of the same type and size', async () => {
    const { evidence } = await createStore();

    const item = await evidence.add(fileOf('Photo.jpg', 'image/jpeg', 'jpeg bytes'));
    const blob = await evidence.openFile(item?.id ?? '', 'image/jpeg');

    expect(blob).not.toBeNull();
    expect(blob?.type).toBe('image/jpeg');
    expect(blob?.size).toBe(item?.byteSize);
    await expect(blob?.text()).resolves.toBe('jpeg bytes');
  });

  it('refuses to open a file under a label it was not sealed with', async () => {
    const { vault } = await createStore();

    await expect(vault.putFile('file-1', bytesOf('secret'), 'a:1')).resolves.toBe(true);
    await expect(vault.getFile('file-1', 'a:1')).resolves.not.toBeNull();
    // Authenticated against the caller's label, so a moved file fails to open.
    await expect(vault.getFile('file-1', 'a:2')).resolves.toBeNull();
  });

  it('drops a blob record that does not validate instead of decrypting it', async () => {
    const { db, vault } = await createStore();

    db.entries.set('file-1', {
      version: SCHEMA_VERSION,
      iv: new Uint8Array(4),
      ciphertext: new ArrayBuffer(8),
      aad: 'a:1',
    });

    await expect(vault.getFile('file-1', 'a:1')).resolves.toBeNull();
  });

  it('stores nothing at all when the browser has nowhere to keep files', async () => {
    const { evidence, vault } = await createStore(true);

    expect(vault.canStoreFiles()).toBe(false);
    await expect(evidence.add(fileOf('Clip.mp4', 'video/mp4', 'video bytes'))).resolves.toBeNull();
    // No record may be left describing a file that was never stored.
    await expect(evidence.list()).resolves.toEqual([]);
  });

  it('erases both the record and the bytes, and leaves the rest alone', async () => {
    const { evidence, db } = await createStore();

    const kept = await evidence.add(fileOf('Kept.png', 'image/png', 'keep me'));
    const doomed = await evidence.add(fileOf('Gone.png', 'image/png', 'delete me'));

    await expect(evidence.remove(doomed?.id ?? '')).resolves.toBe(true);

    expect(db.entries.has(doomed?.id ?? '')).toBe(false);
    expect(db.entries.has(kept?.id ?? '')).toBe(true);
    await expect(evidence.list()).resolves.toEqual([kept]);
  });

  it('lists the newest file first', async () => {
    const { evidence, vault } = await createStore();

    const older: EvidenceItem = {
      id: 'older',
      schemaVersion: SCHEMA_VERSION,
      name: 'Older.png',
      mediaType: 'image/png',
      byteSize: 1,
      description: '',
      capturedAt: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const newer: EvidenceItem = {
      ...older,
      id: 'newer',
      name: 'Newer.png',
      createdAt: '2026-02-01T00:00:00.000Z',
      updatedAt: '2026-02-01T00:00:00.000Z',
    };
    await vault.put(EVIDENCE_ITEM_KIND, older, older.id);
    await vault.put(EVIDENCE_ITEM_KIND, newer, newer.id);

    const listed = await evidence.list();
    expect(listed.map((item) => item.id)).toEqual(['newer', 'older']);
  });

  it('rejects HTML, SVG, scripts, oversized files and empty files before storing', async () => {
    const { evidence, db } = await createStore();

    const blocked = [
      fileOf('page.html', 'text/html', '<script>alert(1)</script>'),
      fileOf('icon.svg', 'image/svg+xml', '<svg onload="alert(1)"/>'),
      fileOf('payload.htm', 'text/plain', 'spoofed extension'),
      fileOf('script.js', 'application/javascript', 'alert(1)'),
      fileOf('empty.txt', 'text/plain', ''),
    ];

    for (const file of blocked) {
      await expect(evidence.add(file)).resolves.toBeNull();
    }

    const oversized = validateEvidenceFile({
      name: 'huge.mp4',
      type: 'video/mp4',
      size: MAX_EVIDENCE_FILE_BYTES + 1,
    });
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) {
      expect(oversized.reason).toBe('too-large');
    }

    expect(db.entries.size).toBe(0);
    await expect(evidence.list()).resolves.toEqual([]);
  });

  it('keeps metadata if IndexedDB refuses to delete file bytes', async () => {
    const db = createMemoryDb();
    db.remove = async () => false;
    const vault = createVaultStore(await createVaultKey(), createMemoryStorage(), db);
    const evidence = createEvidenceStore(vault);

    const added = await evidence.add(fileOf('Keep.pdf', 'application/pdf', '%PDF-1.4'));
    expect(added).not.toBeNull();

    await expect(evidence.remove(added!.id)).resolves.toBe(false);
    await expect(evidence.list()).resolves.toEqual([added]);
  });
});
