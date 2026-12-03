import { describe, expect, it } from 'vitest';
import {
  DIARY_DRAFT_STORAGE_KEY,
  DIARY_ENTRY_KIND,
  createDiaryDraftStore,
  createDiaryStore,
  createVaultKey,
  createVaultStore,
  entryTitleOf,
} from '@/features/privateArea';
import type { KeyValueStorage } from '@/lib/db/safeStorage';
import { SCHEMA_VERSION, type PrivateNote } from '@/types';

/**
 * The diary, against the real cipher and a stand-in for device storage.
 *
 * What matters here is not that a string goes in and comes out again, but where
 * it goes: an entry and a draft both have to be unreadable in the storage they
 * land in, since the diary is the record someone may be forced to hand over.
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

async function createSuite(): Promise<{
  readonly diary: ReturnType<typeof createDiaryStore>;
  readonly draft: ReturnType<typeof createDiaryDraftStore>;
  readonly vault: ReturnType<typeof createVaultStore>;
  readonly storage: KeyValueStorage;
}> {
  const storage = createMemoryStorage();
  const vault = createVaultStore(await createVaultKey(), storage, null);
  return { diary: createDiaryStore(vault), draft: createDiaryDraftStore(vault, storage), vault, storage };
}

function at(iso: string, overrides: Partial<PrivateNote> = {}): PrivateNote {
  return {
    id: iso,
    schemaVersion: SCHEMA_VERSION,
    title: `entry ${iso}`,
    body: `entry ${iso}`,
    occurredAt: iso,
    createdAt: iso,
    updatedAt: iso,
    ...overrides,
  };
}

describe('diary store', () => {
  it('has nothing to list before anything is written', async () => {
    const { diary } = await createSuite();

    await expect(diary.list()).resolves.toEqual([]);
  });

  it('writes the entry into the sealed record list, not into the clear', async () => {
    const { diary, storage } = await createSuite();

    const note = await diary.create({ text: 'He waited by the gate again' });

    expect(note).not.toBeNull();
    // The heading a card shows is the first line of what was written.
    expect(note?.title).toBe('He waited by the gate again');
    await expect(diary.list()).resolves.toEqual([note]);

    // Nothing readable about the entry is left in device storage.
    const raw = storage.getItem('zimcalculator.privateArea.vault.v1') ?? '';
    expect(raw).not.toBe('');
    expect(raw).not.toContain('He waited by the gate again');
  });

  it('keeps the id and the creation time when an entry is edited', async () => {
    const { diary } = await createSuite();

    const created = await diary.create({ text: 'first line\nand the rest of it' });
    const edited = await diary.update(created?.id ?? '', { text: 'a different heading\nand more' });

    expect(edited?.id).toBe(created?.id);
    expect(edited?.createdAt).toBe(created?.createdAt);
    expect(edited?.title).toBe('a different heading');
    expect(edited?.body).toBe('a different heading\nand more');
    // An edit replaces the entry rather than adding a second one.
    await expect(diary.list()).resolves.toHaveLength(1);
  });

  it('reports an edit of an entry that is not there as nothing written', async () => {
    const { diary } = await createSuite();

    await expect(diary.update('missing', { text: 'words' })).resolves.toBeNull();
  });

  it('deletes one entry and leaves the others alone', async () => {
    const { diary } = await createSuite();

    const kept = await diary.create({ text: 'keep this' });
    const doomed = await diary.create({ text: 'delete this' });

    await expect(diary.remove(doomed?.id ?? '')).resolves.toBe(true);
    await expect(diary.list()).resolves.toEqual([kept]);
  });

  it('lists the newest entry first, by the moment it refers to', async () => {
    const { diary, vault } = await createSuite();

    const oldest = at('2026-01-01T08:00:00.000Z');
    const newest = at('2026-03-01T08:00:00.000Z');
    const middle = at('2026-02-01T08:00:00.000Z');
    for (const note of [oldest, newest, middle]) {
      await vault.put(DIARY_ENTRY_KIND, note, note.id);
    }

    const listed = await diary.list();
    expect(listed.map((note) => note.id)).toEqual([newest.id, middle.id, oldest.id]);
  });

  it('drops a record whose fields are damaged rather than listing it', async () => {
    const { diary, vault } = await createSuite();

    await vault.put(DIARY_ENTRY_KIND, { id: 'broken', body: 'no timestamps here' }, 'broken');

    await expect(diary.list()).resolves.toEqual([]);
  });
});

describe('diary draft', () => {
  it('keeps the words being written, sealed, and gives them back', async () => {
    const { draft, storage } = await createSuite();

    await expect(draft.write('I was halfway through a sentence')).resolves.toBe(true);
    await expect(draft.read()).resolves.toBe('I was halfway through a sentence');

    // The point of sealing it: what is on the device is not the sentence.
    const raw = storage.getItem(DIARY_DRAFT_STORAGE_KEY) ?? '';
    expect(raw).not.toBe('');
    expect(raw).not.toContain('halfway through');
  });

  it('has nothing to restore before anything was typed', async () => {
    const { draft } = await createSuite();

    await expect(draft.read()).resolves.toBeNull();
  });

  it('forgets a draft that was emptied or discarded', async () => {
    const { draft, storage } = await createSuite();

    await draft.write('something worth keeping');
    await draft.write('   ');
    await expect(draft.read()).resolves.toBeNull();
    expect(storage.getItem(DIARY_DRAFT_STORAGE_KEY)).toBeNull();

    await draft.write('again');
    draft.clear();
    await expect(draft.read()).resolves.toBeNull();
  });

  it('refuses a draft sealed under a different vault key', async () => {
    const storage = createMemoryStorage();
    const before = createDiaryDraftStore(
      createVaultStore(await createVaultKey(), storage, null),
      storage,
    );
    await before.write('written under the old key');

    const after = createDiaryDraftStore(
      createVaultStore(await createVaultKey(), storage, null),
      storage,
    );
    await expect(after.read()).resolves.toBeNull();
  });
});

describe('entry heading', () => {
  it('takes the first line that has words in it', () => {
    expect(entryTitleOf('  \n\nThe gate was open\nand so was the door')).toBe('The gate was open');
    expect(entryTitleOf('one line only')).toBe('one line only');
  });

  it('keeps a long heading to something a card can hold', () => {
    expect(entryTitleOf('a'.repeat(400))).toHaveLength(120);
  });

  it('has no heading for text that is only whitespace', () => {
    expect(entryTitleOf('   \n\t\n')).toBe('');
  });
});
