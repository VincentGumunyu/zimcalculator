'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { LockIcon, PlusIcon } from '@/components/ui/icons';
import {
  createDiaryDraftStore,
  createDiaryStore,
  type DiaryDraftStore,
  type DiaryStore,
  type VaultStore,
} from '@/features/privateArea';
import type { PrivateNote } from '@/types';
import { DiaryEntryModal } from './DiaryEntryModal';
import { VaultPanel } from './VaultPanel';

/**
 * The diary.
 *
 * Reached from the vault menu, so it carries the same two escape hatches as
 * every other screen inside the area: back to the menu, and lock the whole
 * thing. Escape is handled by the area itself — including while an entry is
 * being written, because one keystroke to hide everything cannot be given up
 * on the screen where someone is most likely to need it. The draft is what
 * makes that safe: text typed here survives the area closing over it.
 *
 * Entries are read from the vault on mount and after every change, so the list
 * is a view of what is actually stored rather than of what this screen thinks
 * it stored. A save that did not reach storage leaves the editor open and says
 * so, because a card for an entry that is not there is the one thing a diary
 * must never show.
 *
 * Tapping an entry reads it. It opens without a cursor, and changing it takes
 * an explicit Edit, so looking back at something written in a hurry cannot
 * rewrite it. Nothing on this screen deletes anything in one tap: the delete
 * control lives inside the editor and asks twice.
 */

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/**
 * Times are written out by hand rather than through `Intl`, so a card reads the
 * same on every device the app is carried on — including the older Android
 * WebViews this is built for, whose locale data is not something to rely on for
 * a timestamp someone may later hold up as a record.
 */
function clockTime(date: Date): string {
  const hour24 = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const period = hour24 < 12 ? 'AM' : 'PM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${minutes} ${period}`;
}

/** Midnight local, so two entries on the same day compare as zero apart. */
function dayStart(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/**
 * How an entry's moment reads at a glance: relative while that is still what
 * the reader means by the day, and an explicit date once it no longer is.
 */
export function formatEntryTimestamp(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  const daysApart = Math.round((dayStart(now) - dayStart(date)) / 86_400_000);
  if (daysApart === 0) {
    return `Today, ${clockTime(date)}`;
  }
  if (daysApart === 1) {
    return `Yesterday, ${clockTime(date)}`;
  }
  return `${date.getDate()} ${MONTHS[date.getMonth()]}, ${clockTime(date)}`;
}

/**
 * The part of an entry that is not its heading.
 *
 * The first line has already been read as the title above it, so repeating it
 * here would show the same sentence twice on one card.
 */
export function previewOf(body: string): string {
  return body
    .replace(/^\s*[^\n]*\n?/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

type Editor =
  | { readonly mode: 'new' }
  | { readonly mode: 'view'; readonly note: PrivateNote }
  | { readonly mode: 'edit'; readonly note: PrivateNote };

export interface DiaryScreenProps {
  /** Storage for sealed entries and the draft. `null` only while locked. */
  readonly vault: VaultStore | null;
  readonly onBack: () => void;
  readonly onLock: () => void;
}

/** A moment, and as much of what was written about it as fits on one card. */
function EntryCard({
  entry,
  now,
  onOpen,
}: {
  readonly entry: PrivateNote;
  readonly now: Date;
  readonly onOpen: (note: PrivateNote) => void;
}) {
  const preview = previewOf(entry.body);
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(entry)}
        aria-label={entry.title.length === 0 ? 'Open diary entry' : `Open ${entry.title}`}
        data-testid={`diary-entry-${entry.id}`}
        className="flex w-full flex-col gap-1 rounded-2xl border border-app-border bg-app-surface p-4 text-left shadow-app-card transition-colors hover:bg-app-surface-muted"
      >
        <span className="flex items-start justify-between gap-3">
          <span
            className="text-xs font-medium text-app-secondary"
            data-testid={`diary-entry-time-${entry.id}`}
          >
            {formatEntryTimestamp(entry.occurredAt, now)}
          </span>
          <span className="flex shrink-0 items-center gap-1 rounded-full bg-app-accent-soft px-2 py-0.5 text-xs font-medium text-app-accent-strong">
            <LockIcon className="h-3.5 w-3.5" />
            Encrypted
          </span>
        </span>
        {entry.title.length === 0 ? null : (
          <span className="break-words font-semibold text-app-text">{entry.title}</span>
        )}
        {preview.length === 0 ? null : (
          <span className="line-clamp-2 break-words text-sm text-app-secondary">{preview}</span>
        )}
      </button>
    </li>
  );
}

export function DiaryScreen({ vault, onBack, onLock }: DiaryScreenProps) {
  const [entries, setEntries] = useState<readonly PrivateNote[]>([]);
  const [phase, setPhase] = useState<'opening' | 'ready'>('opening');
  const [editor, setEditor] = useState<Editor | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const store: DiaryStore | null = useMemo(
    () => (vault === null ? null : createDiaryStore(vault)),
    [vault],
  );
  const draft: DiaryDraftStore | null = useMemo(
    () => (vault === null ? null : createDiaryDraftStore(vault)),
    [vault],
  );

  const reload = useCallback(async (): Promise<void> => {
    const next = store === null ? [] : await store.list();
    setEntries(next);
    setPhase('ready');
  }, [store]);

  // The list is drawn from storage, so a reopened area shows what was written
  // rather than a fresh, empty page.
  useEffect(() => {
    let cancelled = false;
    setPhase('opening');
    void (async () => {
      const next = store === null ? [] : await store.list();
      if (cancelled) {
        return;
      }
      setEntries(next);
      setPhase('ready');
    })();
    return () => {
      cancelled = true;
    };
  }, [store]);

  const saveEntry = useCallback(
    async (text: string): Promise<boolean> => {
      if (store === null) {
        return false;
      }
      const written =
        editor !== null && editor.mode === 'edit'
          ? await store.update(editor.note.id, { text })
          : await store.create({ text });
      if (written === null) {
        return false;
      }
      setNotice(null);
      await reload();
      return true;
    },
    [editor, reload, store],
  );

  const deleteEntry = useCallback(
    async (id: string): Promise<boolean> => {
      if (store === null) {
        return false;
      }
      const removed = await store.remove(id);
      if (!removed) {
        return false;
      }
      setNotice(null);
      await reload();
      return true;
    },
    [reload, store],
  );

  // Fixed when the screen opens, so every card reads against the same "now".
  const now = useMemo(() => new Date(), []);

  return (
    <VaultPanel>
      <header className="pt-safe sticky top-0 z-20 flex items-center justify-between gap-2 rounded-3xl bg-app-primary px-4 pb-3 text-app-primary-on shadow-app-header">
        <h2 className="text-lg font-semibold">My Diary</h2>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onBack}
            data-testid="diary-back"
            className="min-h-11 rounded-2xl px-3 text-sm font-medium hover:bg-white/10"
          >
            Back
          </button>
          <button
            type="button"
            onClick={onLock}
            aria-label="Lock vault and return to calculator"
            data-testid="private-area-lock"
            className="min-h-11 rounded-2xl px-3 text-sm font-medium hover:bg-white/10"
          >
            Lock now
          </button>
        </div>
      </header>

      <button
        type="button"
        onClick={() => setEditor({ mode: 'new' })}
        disabled={store === null}
        data-testid="diary-new-entry"
        className="flex min-h-16 w-full items-center justify-center gap-2 rounded-2xl bg-app-primary px-5 py-4 text-lg font-semibold text-app-primary-on shadow-app-card transition hover:bg-app-primary-strong active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <PlusIcon className="h-6 w-6" />
        New Entry
      </button>

      {phase === 'opening' ? (
        <p className="text-sm text-app-secondary" data-testid="diary-loading">
          Opening the diary...
        </p>
      ) : (
        <p className="text-sm text-app-secondary" data-testid="diary-count">
          {entries.length === 1 ? '1 entry' : `${entries.length} entries`}
        </p>
      )}

      {phase === 'ready' && entries.length === 0 ? (
        <p
          data-testid="diary-empty"
          className="rounded-2xl border border-dashed border-app-border bg-app-surface px-4 py-12 text-center text-sm text-app-secondary"
        >
          Your diary is empty. Tap + to write your first entry.
        </p>
      ) : null}

      {entries.length === 0 ? null : (
        <ul className="flex flex-col gap-3">
          {entries.map((entry) => (
            <EntryCard
              key={entry.id}
              entry={entry}
              now={now}
              onOpen={(note) => setEditor({ mode: 'view', note })}
            />
          ))}
        </ul>
      )}

      {editor === null ? null : (
        <DiaryEntryModal
          key={editor.mode === 'new' ? 'new' : `${editor.mode}:${editor.note.id}`}
          mode={editor.mode}
          initialText={editor.mode === 'new' ? '' : editor.note.body}
          draft={draft}
          onSave={saveEntry}
          onDelete={editor.mode === 'edit' ? () => deleteEntry(editor.note.id) : undefined}
          onEdit={
            editor.mode === 'view' ? () => setEditor({ mode: 'edit', note: editor.note }) : undefined
          }
          onClose={() => setEditor(null)}
        />
      )}

      <footer className="mt-auto flex flex-col items-center gap-1 pt-4 text-center">
        <p role="status" className="text-xs text-app-secondary" data-testid="diary-notice">
          {notice ?? ''}
        </p>
        <p className="text-xs text-app-secondary">
          Diary entries are encrypted on this device before saving.
        </p>
      </footer>
    </VaultPanel>
  );
}
