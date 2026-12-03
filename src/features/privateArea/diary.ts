/**
 * The diary.
 *
 * An entry is text, so unlike evidence it needs no second store: the words go
 * straight into the vault's encrypted record list, bound to their own
 * `kind:id` label like everything else behind the lock. Reading the diary is
 * therefore one decryption per entry, and nothing about the list — how many
 * entries, how long, when they were touched — leaves the vault in the clear
 * beyond the routing fields the vault already keeps.
 *
 * The draft is the one thing here that outlives a session on purpose. Someone
 * writing an account of what happened to them may be interrupted, may run out
 * of battery, or may have the area lock itself under them; losing the sentence
 * they were in the middle of is not an acceptable outcome. So the text being
 * written is sealed under the vault key and kept as they type, and offered back
 * the next time an entry is started. It is deliberately sealed rather than
 * written in the clear: a half-finished account of an assault sitting readable
 * in device storage is exactly the artefact this application exists to avoid.
 */

import {
  getLocalStorage,
  readJson,
  writeJson,
  type KeyValueStorage,
} from '@/lib/db/safeStorage';
import { createId, nowIso } from '@/lib/utils';
import { isEncryptedPayload, isPrivateNote, isRecord } from '@/lib/validation/guards';
import { SCHEMA_VERSION, type EncryptedPayload, type PrivateNote } from '@/types';
import type { VaultStore } from './vaultStore';

/** Vault record kind owned by this feature. */
export const DIARY_ENTRY_KIND = 'diary-entry';

/** Versioned storage key for the entry currently being written. */
export const DIARY_DRAFT_STORAGE_KEY = 'zimcalculator.privateArea.diaryDraft.v1';

/**
 * How often the text being written is sealed into the draft while it is typed.
 *
 * Three seconds is short enough that an interruption costs a sentence, and long
 * enough that the encryption is not run on every keystroke.
 */
export const DIARY_AUTOSAVE_INTERVAL_MS = 3_000;

/** Binds a sealed draft to its purpose, as records are bound to their id. */
const DIARY_DRAFT_AAD = 'diary-draft';

/**
 * How much of the first line counts as an entry's heading.
 *
 * The diary is written as one stream of text, so the heading a card shows is
 * taken from the first line rather than asked for separately — anything more
 * would be a field to fill in when someone is in a hurry to be understood.
 */
const TITLE_LIMIT = 120;

/** The heading a card shows for a piece of text: its first line that has words. */
export function entryTitleOf(text: string): string {
  const line = text.split('\n').find((candidate) => candidate.trim().length > 0) ?? '';
  return line.trim().slice(0, TITLE_LIMIT);
}

export interface DiaryEntryInput {
  /** The whole entry, exactly as it was written. */
  readonly text: string;
}

export interface DiaryStore {
  /** Every entry, newest first by the moment it refers to. */
  list(): Promise<readonly PrivateNote[]>;
  /** Seals and stores a new entry. `null` when nothing was stored. */
  create(input: DiaryEntryInput): Promise<PrivateNote | null>;
  /**
   * Seals and replaces an entry's text, keeping its id and when it was created.
   * `null` when the entry is not there or nothing was stored.
   */
  update(id: string, input: DiaryEntryInput): Promise<PrivateNote | null>;
  /** Deletes an entry outright. `false` when the delete was not durable. */
  remove(id: string): Promise<boolean>;
}

export function createDiaryStore(vault: VaultStore): DiaryStore {
  async function readAll(): Promise<readonly PrivateNote[]> {
    const values = await vault.list<unknown>(DIARY_ENTRY_KIND);
    return values.filter(isPrivateNote);
  }

  /** The entry is dated by when it refers to, not by when it was typed. */
  function newestFirst(notes: readonly PrivateNote[]): readonly PrivateNote[] {
    return [...notes].sort((left, right) => {
      if (left.occurredAt === right.occurredAt) {
        return 0;
      }
      return left.occurredAt < right.occurredAt ? 1 : -1;
    });
  }

  return {
    async list(): Promise<readonly PrivateNote[]> {
      return newestFirst(await readAll());
    },

    async create(input: DiaryEntryInput): Promise<PrivateNote | null> {
      const at = nowIso();
      const note: PrivateNote = {
        id: createId(),
        schemaVersion: SCHEMA_VERSION,
        // Denormalised from the text so the list never has to parse an entry to
        // draw its heading; rewritten on every save, so it cannot drift.
        title: entryTitleOf(input.text),
        body: input.text,
        occurredAt: at,
        createdAt: at,
        updatedAt: at,
      };

      if ((await vault.put(DIARY_ENTRY_KIND, note, note.id)) === null) {
        return null;
      }
      return note;
    },

    async update(id: string, input: DiaryEntryInput): Promise<PrivateNote | null> {
      const current = (await readAll()).find((note) => note.id === id);
      if (current === undefined) {
        return null;
      }

      const next: PrivateNote = {
        ...current,
        title: entryTitleOf(input.text),
        body: input.text,
        updatedAt: nowIso(),
      };

      if ((await vault.put(DIARY_ENTRY_KIND, next, id)) === null) {
        return null;
      }
      return next;
    },

    async remove(id: string): Promise<boolean> {
      return vault.remove(DIARY_ENTRY_KIND, id);
    },
  };
}

interface PersistedDraft {
  readonly schemaVersion: number;
  readonly encrypted: EncryptedPayload;
}

/**
 * The text of the entry currently being written, kept outside the session.
 *
 * `read` returns `null` for anything it cannot open, which includes a draft
 * sealed under a vault key that no longer exists: an unopenable draft is
 * dropped rather than guessed at, exactly as a record is.
 */
export interface DiaryDraftStore {
  /** The sealed draft, or `null` when there is nothing to restore. */
  read(): Promise<string | null>;
  /** Seals and stores the draft. `false` when this device would not keep it. */
  write(text: string): Promise<boolean>;
  /** Drops the draft. Nothing to do when there was not one. */
  clear(): void;
}

export function createDiaryDraftStore(
  vault: VaultStore,
  storage: KeyValueStorage | null = getLocalStorage(),
): DiaryDraftStore {
  return {
    async read(): Promise<string | null> {
      if (storage === null) {
        return null;
      }
      const raw = readJson<unknown>(storage, DIARY_DRAFT_STORAGE_KEY);
      if (!isRecord(raw) || !isEncryptedPayload(raw['encrypted'])) {
        return null;
      }
      const text = await vault.openText(raw['encrypted']);
      // Whitespace is not writing, so a draft made of it is nothing to restore.
      return text === null || text.trim().length === 0 ? null : text;
    },

    async write(text: string): Promise<boolean> {
      if (storage === null) {
        return false;
      }
      if (text.trim().length === 0) {
        // An emptied editor has no draft to come back to; leaving the last
        // non-empty text behind would offer the user words they deleted.
        storage.removeItem(DIARY_DRAFT_STORAGE_KEY);
        return true;
      }
      const encrypted = await vault.sealText(DIARY_DRAFT_AAD, text);
      const payload: PersistedDraft = { schemaVersion: SCHEMA_VERSION, encrypted };
      return writeJson(storage, DIARY_DRAFT_STORAGE_KEY, payload);
    },

    clear(): void {
      storage?.removeItem(DIARY_DRAFT_STORAGE_KEY);
    },
  };
}
