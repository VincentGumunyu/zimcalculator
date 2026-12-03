import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DiaryEntryModal } from '@/components/privateArea/DiaryEntryModal';
import type { DiaryDraftStore } from '@/features/privateArea';

/**
 * The diary editor on its own.
 *
 * The behaviour worth pinning down is what happens when the writing is
 * interrupted: the draft, the question before discarding, and the fact that
 * Escape is left alone. Storage is a stand-in here so each of those can be
 * asked for directly; the real cipher is covered by the store tests, and the
 * whole screen by the private-area tests.
 */

interface MemoryDraft extends DiaryDraftStore {
  readonly text: string | null;
}

function createMemoryDraft(initial: string | null = null): MemoryDraft {
  let text = initial;
  return {
    get text() {
      return text;
    },
    async read() {
      return text;
    },
    async write(value: string) {
      text = value.trim().length === 0 ? null : value;
      return true;
    },
    clear() {
      text = null;
    },
  };
}

function renderEditor(overrides: {
  readonly mode?: 'new' | 'edit' | 'view';
  readonly initialText?: string;
  readonly draft?: MemoryDraft;
  readonly onSave?: (text: string) => Promise<boolean>;
  readonly onDelete?: () => Promise<boolean>;
  readonly onEdit?: () => void;
  readonly onClose?: () => void;
}): void {
  render(
    <DiaryEntryModal
      mode={overrides.mode ?? 'new'}
      initialText={overrides.initialText ?? ''}
      draft={overrides.draft ?? createMemoryDraft()}
      onSave={overrides.onSave ?? (async () => true)}
      onDelete={overrides.onDelete}
      onEdit={overrides.onEdit}
      onClose={overrides.onClose ?? (() => undefined)}
    />,
  );
}

function editor(): HTMLElement {
  return screen.getByTestId('diary-textarea');
}

afterEach(() => {
  vi.useRealTimers();
});

describe('diary editor - keeping the writing', () => {
  it('seals what was typed into a draft as it is typed', async () => {
    vi.useFakeTimers();
    const draft = createMemoryDraft();
    renderEditor({ draft });

    fireEvent.change(editor(), { target: { value: 'He was waiting by the gate' } });
    await act(async () => {
      vi.advanceTimersByTime(3_000);
    });

    expect(draft.text).toBe('He was waiting by the gate');
  });

  it('does not re-seal the same words on every tick', async () => {
    vi.useFakeTimers();
    const draft = createMemoryDraft();
    const write = vi.spyOn(draft, 'write');
    renderEditor({ draft });

    // Nothing has been typed, so there is nothing to write.
    await act(async () => {
      vi.advanceTimersByTime(3_000);
    });
    expect(write).not.toHaveBeenCalled();

    fireEvent.change(editor(), { target: { value: 'one sentence' } });
    await act(async () => {
      vi.advanceTimersByTime(3_000);
    });
    await act(async () => {
      vi.advanceTimersByTime(3_000);
    });

    expect(write).toHaveBeenCalledTimes(1);
  });
});

describe('diary editor - coming back to a draft', () => {
  it('offers back a draft left by an interrupted session', async () => {
    const draft = createMemoryDraft('I got as far as the shop');
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderEditor({ draft });

    await waitFor(() => expect(editor()).toHaveValue('I got as far as the shop'));
    expect(confirm).toHaveBeenCalledWith('You have an unsaved draft. Would you like to restore it?');
  });

  it('drops a draft the user does not want back', async () => {
    const draft = createMemoryDraft('words from last time');
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderEditor({ draft });

    await waitFor(() => expect(draft.text).toBeNull());
    expect(editor()).toHaveValue('');
  });
});

describe('diary editor - leaving with writing on screen', () => {
  it('asks before throwing the words away, and keeps them if told to', async () => {
    const draft = createMemoryDraft();
    const onClose = vi.fn();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderEditor({ draft, onClose });

    fireEvent.change(editor(), { target: { value: 'half of a sentence' } });
    // Stand in for an auto-save that already happened.
    await draft.write('half of a sentence');
    fireEvent.click(screen.getByTestId('diary-editor-back'));

    expect(confirm).toHaveBeenCalledWith(
      'You have unsaved changes. Are you sure you want to discard them?',
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(editor()).toHaveValue('half of a sentence');
    expect(draft.text).toBe('half of a sentence');

    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByTestId('diary-editor-back'));

    expect(onClose).toHaveBeenCalledTimes(1);
    // An intentional discard takes the draft with it.
    expect(draft.text).toBeNull();
  });

  it('closes a new entry with nothing in it without asking', () => {
    const confirm = vi.spyOn(window, 'confirm');
    const onClose = vi.fn();
    renderEditor({ onClose });

    fireEvent.click(screen.getByTestId('diary-editor-back'));

    expect(confirm).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not intercept Escape, which is the area panic exit', () => {
    const seen = vi.fn();
    // Stands in for the area's own capture-phase listener on `document`.
    document.addEventListener('keydown', seen, true);
    renderEditor({});

    fireEvent.keyDown(editor(), { key: 'Escape' });

    expect(seen).toHaveBeenCalledTimes(1);
    document.removeEventListener('keydown', seen, true);
  });
});

describe('diary editor - reading an entry', () => {
  it('shows the whole entry with no editable field until Edit is pressed', () => {
    const onEdit = vi.fn();
    renderEditor({
      mode: 'view',
      initialText: 'He was waiting by the gate\n\nI did not open it.',
      onEdit,
    });

    const view = screen.getByTestId('diary-view-text');
    expect(view).toHaveTextContent('He was waiting by the gate');
    expect(view).toHaveTextContent('I did not open it.');
    expect(screen.queryByTestId('diary-textarea')).toBeNull();
    expect(screen.queryByTestId('diary-editor-save')).toBeNull();

    fireEvent.click(screen.getByTestId('diary-entry-edit'));
    expect(onEdit).toHaveBeenCalledTimes(1);
  });

  it('does not offer to save or delete from the read-only view', () => {
    renderEditor({ mode: 'view', initialText: 'Kept as it was' });

    expect(screen.queryByTestId('diary-editor-save')).toBeNull();
    expect(screen.queryByTestId('diary-editor-delete')).toBeNull();
  });

  it('touches no draft while an entry is only being read', async () => {
    vi.useFakeTimers();
    const draft = createMemoryDraft('a draft from another entry');
    const write = vi.spyOn(draft, 'write');
    const clear = vi.spyOn(draft, 'clear');
    renderEditor({ mode: 'view', initialText: 'Kept as it was', draft });

    await act(async () => {
      vi.advanceTimersByTime(9_000);
    });

    expect(write).not.toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
    // And the draft is not offered back as if this entry were a new one.
    expect(screen.queryByTestId('diary-textarea')).toBeNull();
  });
});

describe('diary editor - the writing field', () => {
  it('is a real textarea that accepts typing', () => {
    renderEditor({});

    const field = editor();
    expect(field.tagName).toBe('TEXTAREA');
    expect(field).not.toHaveAttribute('readonly');
    expect(field).not.toBeDisabled();

    fireEvent.change(field, { target: { value: 'typed with the keyboard' } });
    expect(field).toHaveValue('typed with the keyboard');
  });
});

describe('diary editor - saving', () => {
  it('hands the text over, clears the draft and closes', async () => {
    const draft = createMemoryDraft();
    await draft.write('typed but not yet saved');
    const onSave = vi.fn(async () => true);
    const onClose = vi.fn();
    renderEditor({ mode: 'edit', initialText: 'typed but not yet saved', draft, onSave, onClose });

    fireEvent.click(screen.getByTestId('diary-editor-save'));

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(onSave).toHaveBeenCalledWith('typed but not yet saved');
    expect(draft.text).toBeNull();
  });

  it('says so and keeps the words when nothing reached storage', async () => {
    const onClose = vi.fn();
    renderEditor({ onSave: async () => false, onClose });

    fireEvent.change(editor(), { target: { value: 'worth keeping' } });
    fireEvent.click(screen.getByTestId('diary-editor-save'));

    await waitFor(() =>
      expect(screen.getByTestId('diary-editor-notice')).toHaveTextContent('would not save'),
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(editor()).toHaveValue('worth keeping');
  });

  it('will not save an entry that has nothing in it', () => {
    renderEditor({});

    expect(screen.getByTestId('diary-editor-save')).toBeDisabled();

    fireEvent.change(editor(), { target: { value: '   \n  ' } });
    expect(screen.getByTestId('diary-editor-save')).toBeDisabled();

    fireEvent.change(editor(), { target: { value: 'a word' } });
    expect(screen.getByTestId('diary-editor-save')).toBeEnabled();
  });
});

describe('diary editor - deleting', () => {
  it('deletes an existing entry only after a second confirmation', async () => {
    const onDelete = vi.fn(async () => true);
    const onClose = vi.fn();
    renderEditor({ mode: 'edit', initialText: 'an entry', onDelete, onClose });

    fireEvent.click(screen.getByTestId('diary-editor-delete'));
    expect(screen.getByTestId('diary-editor-delete-question')).toBeVisible();

    // Keeping it puts the editor back exactly as it was.
    fireEvent.click(screen.getByTestId('diary-editor-delete-cancel'));
    expect(screen.queryByTestId('diary-editor-delete-question')).toBeNull();
    expect(onDelete).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('diary-editor-delete'));
    fireEvent.click(screen.getByTestId('diary-editor-delete-confirm'));

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it('offers no delete for an entry that does not exist yet', () => {
    renderEditor({ mode: 'new' });

    expect(screen.queryByTestId('diary-editor-delete')).toBeNull();
  });
});
