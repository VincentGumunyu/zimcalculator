'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { DIARY_AUTOSAVE_INTERVAL_MS, type DiaryDraftStore } from '@/features/privateArea';

/**
 * The diary editor, and the read-only view of an entry.
 *
 * A full-screen text area rather than a dialog sitting over the list: what is
 * being written is the only thing that matters while it is being written, and
 * on a phone held in one hand a half-height sheet is a place to mistype. A
 * saved entry opens in the same frame without a cursor, so reading one is not
 * one stray keystroke away from changing it; Edit switches to the editor on
 * purpose.
 *
 * The editor protects the writing in three ways, because the person writing may
 * be doing it in a hurry, in the dark, or with someone in the next room:
 *
 *  - The text is sealed into a draft as it is typed, so an interruption, a flat
 *    battery or the area locking itself costs at most a few seconds. Nothing on
 *    this screen can close the editor without that draft existing first.
 *  - Leaving deliberately asks before the words are thrown away, and only an
 *    answer that says so drops the draft.
 *  - Escape is deliberately *not* intercepted: it is the area's panic exit, and
 *    it must stay one keystroke even here. The draft is what makes that safe.
 *
 * Nothing here claims an entry was written when it was not: a save that did not
 * reach storage says so, and leaves the editor open with the words still in it.
 */

const DISCARD_QUESTION = 'You have unsaved changes. Are you sure you want to discard them?';
const RESTORE_QUESTION = 'You have an unsaved draft. Would you like to restore it?';

export interface DiaryEntryModalProps {
  readonly mode: 'new' | 'edit' | 'view';
  /** The text the editor opens with. Empty for a new entry. */
  readonly initialText: string;
  /** Where the typed text is kept between sessions. `null` only while locked. */
  readonly draft: DiaryDraftStore | null;
  /** Seals and stores the text. `false` when nothing was stored. */
  readonly onSave: (text: string) => Promise<boolean>;
  /** Only for an existing entry, and only after a second confirmation. */
  readonly onDelete?: () => Promise<boolean>;
  /** Switches a read-only entry into the editor. View mode only. */
  readonly onEdit?: () => void;
  /** Called once the editor is finished with. */
  readonly onClose: () => void;
}

export function DiaryEntryModal({
  mode,
  initialText,
  draft,
  onSave,
  onDelete,
  onEdit,
  onClose,
}: DiaryEntryModalProps) {
  const [text, setText] = useState(initialText);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  // Read by the auto-save timer, which is registered once and must not be
  // re-created on every keystroke: a timer that restarts each time you type is
  // a timer that never fires.
  const latestText = useRef(text);
  // What the draft already holds, so an unchanged sentence is not re-sealed
  // every three seconds for as long as the editor stays open. Starting from the
  // text the editor opened with means an untouched entry is never sealed at all.
  const savedDraft = useRef<string | null>(initialText);

  useEffect(() => {
    latestText.current = text;
  }, [text]);

  useEffect(() => {
    if (mode !== 'view') {
      textareaRef.current?.focus();
    }
  }, [mode]);

  // An entry left behind by an interrupted session is offered back rather than
  // silently dropped, and a draft the user does not want is discarded here so
  // the question is not asked again every time an entry is started.
  useEffect(() => {
    if (mode !== 'new' || draft === null) {
      return;
    }
    let cancelled = false;
    void (async () => {
      const stored = await draft.read();
      if (cancelled || stored === null) {
        return;
      }
      if (window.confirm(RESTORE_QUESTION)) {
        savedDraft.current = stored;
        setText(stored);
      } else {
        draft.clear();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [draft, mode]);

  /*
    Only a new entry is drafted. An entry that already exists is in storage, so
    the text on screen is the only copy of nothing; a new one is the only copy
    of itself until Save is pressed. Keeping the two in one slot would offer the
    words of an edit back as the start of an unrelated entry.
  */
  useEffect(() => {
    if (draft === null || mode !== 'new') {
      return;
    }
    const timer = window.setInterval(() => {
      const value = latestText.current;
      if (value === savedDraft.current) {
        return;
      }
      savedDraft.current = value;
      void draft.write(value);
    }, DIARY_AUTOSAVE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [draft, mode]);

  /** For an existing entry, "changed" means changed; for a new one, not empty. */
  const hasChanges =
    mode === 'view' ? false : mode === 'edit' ? text !== initialText : text.trim().length > 0;

  const dismiss = useCallback((): void => {
    if (hasChanges && !window.confirm(DISCARD_QUESTION)) {
      return;
    }
    // An answer that reached this line is an answer to discard, so the draft
    // goes with it: keeping it would offer the words back on the next entry.
    draft?.clear();
    onClose();
  }, [draft, hasChanges, onClose]);

  async function save(): Promise<void> {
    const value = text.trim();
    if (value.length === 0 || busy) {
      return;
    }
    setBusy(true);
    setNotice(null);
    const stored = await onSave(value);
    setBusy(false);
    if (!stored) {
      setNotice('This device would not save that entry, so nothing was written.');
      return;
    }
    draft?.clear();
    onClose();
  }

  async function remove(): Promise<void> {
    if (onDelete === undefined || busy) {
      return;
    }
    setBusy(true);
    setNotice(null);
    const removed = await onDelete();
    setBusy(false);
    if (!removed) {
      setConfirmingDelete(false);
      setNotice('This device would not delete that entry, so it is still here.');
      return;
    }
    draft?.clear();
    onClose();
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={
        mode === 'new' ? 'New diary entry' : mode === 'edit' ? 'Edit diary entry' : 'Diary entry'
      }
      data-testid="diary-editor"
      className="fixed inset-0 z-60 flex flex-col bg-app-base"
    >
      <header className="pt-safe mx-3 mt-3 flex items-center justify-between gap-2 rounded-3xl bg-app-primary px-4 py-3 text-app-primary-on shadow-app-header sm:mx-4">
        <h2 className="text-lg font-semibold">
          {mode === 'new' ? 'New entry' : mode === 'edit' ? 'Edit entry' : 'Entry'}
        </h2>
        <button
          type="button"
          onClick={dismiss}
          data-testid="diary-editor-back"
          className="min-h-11 rounded-2xl px-3 text-sm font-medium hover:bg-white/10"
        >
          Back
        </button>
      </header>

      <div className="mx-auto flex w-full max-w-md flex-1 flex-col gap-3 overflow-y-auto px-3 py-4 pb-safe sm:px-4">
        {mode === 'view' ? (
          <>
            <p className="text-sm text-app-secondary">What happened?</p>
            {/*
              Read-only on purpose: nothing typed at an entry can change it.
              The whitespace is kept, because the line breaks are part of how
              the day was written down.
            */}
            <div
              data-testid="diary-view-text"
              className="min-h-56 flex-1 whitespace-pre-wrap break-words rounded-2xl border border-app-border bg-app-surface p-4 text-base leading-relaxed text-app-text"
            >
              {text}
            </div>
            <p className="text-center text-xs text-app-secondary">
              This entry is stored encrypted on this device.
            </p>
          </>
        ) : (
          <>
            <label htmlFor="diary-editor-text" className="text-sm text-app-secondary">
              What happened?
            </label>
            {/*
              A plain controlled textarea: no `readOnly`, no `disabled`, a
              caret by default and a `change` handler that writes every
              keystroke into state. It is never rendered in the read-only view
              above, so arriving here always means the entry can be typed into.
            */}
            <textarea
              id="diary-editor-text"
              ref={textareaRef}
              value={text}
              onChange={(event) => setText(event.target.value)}
              autoFocus
              spellCheck={false}
              autoComplete="off"
              data-testid="diary-textarea"
              className="min-h-56 flex-1 resize-none rounded-2xl border border-app-border bg-app-surface p-4 text-base leading-relaxed text-app-text"
            />
          </>
        )}

        {mode !== 'view' && confirmingDelete ? (
          <div className="flex flex-col gap-2 rounded-2xl border border-app-danger bg-app-danger-soft p-3">
            <p className="text-sm text-app-danger" data-testid="diary-editor-delete-question">
              Delete this entry? This cannot be undone.
            </p>
            <Button
              variant="danger"
              size="sm"
              onClick={() => void remove()}
              disabled={busy}
              data-testid="diary-editor-delete-confirm"
            >
              Delete
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setConfirmingDelete(false)}
              disabled={busy}
              data-testid="diary-editor-delete-cancel"
            >
              Keep
            </Button>
          </div>
        ) : null}

        <div className="flex flex-col gap-2">
          {mode === 'view' ? (
            <>
              <Button
                variant="primary"
                size="lg"
                fullWidth
                onClick={() => onEdit?.()}
                data-testid="diary-entry-edit"
              >
                Edit
              </Button>
              <Button
                variant="secondary"
                size="lg"
                fullWidth
                onClick={dismiss}
                data-testid="diary-editor-cancel"
              >
                Back
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="primary"
                size="lg"
                fullWidth
                onClick={() => void save()}
                disabled={busy || text.trim().length === 0}
                data-testid="diary-editor-save"
              >
                {busy ? 'Saving...' : 'Save'}
              </Button>
              <Button
                variant="secondary"
                size="lg"
                fullWidth
                onClick={dismiss}
                disabled={busy}
                data-testid="diary-editor-cancel"
              >
                Cancel
              </Button>
              {mode === 'edit' && onDelete !== undefined && !confirmingDelete ? (
                <Button
                  variant="ghost"
                  fullWidth
                  onClick={() => setConfirmingDelete(true)}
                  disabled={busy}
                  data-testid="diary-editor-delete"
                >
                  Delete entry
                </Button>
              ) : null}
            </>
          )}
        </div>

        <p
          role="status"
          className="text-center text-xs text-app-secondary"
          data-testid="diary-editor-notice"
        >
          {notice ?? ''}
        </p>
      </div>
    </div>
  );
}
