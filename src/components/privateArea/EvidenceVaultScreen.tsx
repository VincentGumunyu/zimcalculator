'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from 'react';
import { Button } from '@/components/ui/Button';
import {
  DocumentIcon,
  ImageIcon,
  PlusIcon,
  TrashIcon,
  VideoIcon,
  type IconProps,
} from '@/components/ui/icons';
import {
  EVIDENCE_ACCEPT_ATTRIBUTE,
  createEvidenceStore,
  isSafePlainText,
  isSafeRasterImage,
  validateEvidenceFile,
  type VaultStore,
} from '@/features/privateArea';
import type { EvidenceItem } from '@/types';
import { EvidenceViewer } from './EvidenceViewer';
import { formatBytes, kindFor, KIND_LABELS, type EvidenceKind } from './evidenceDisplay';
import { VaultPanel } from './VaultPanel';

/**
 * The encrypted evidence store.
 *
 * Reached from the vault menu, so it carries the same two escape hatches as
 * every other screen inside the area: back to the menu, and lock the whole
 * thing. Escape is handled by the area itself.
 *
 * A file is written in two places under one id — metadata in the encrypted
 * record list, bytes in encrypted IndexedDB storage — and the screen reads them
 * back on mount, so closing the area and reopening it shows the same shelf
 * rather than an empty one. Images are shown as themselves, from the decrypted
 * blob, through an object URL that is revoked the moment the tile goes away.
 *
 * The one tap that is never allowed to delete anything stands: a file is
 * removed only after a second confirmation, on its own tile, and only then are
 * its bytes erased. The footer says where the files actually are and that they
 * stay on the device, because on a phone handed to somebody else that is the
 * question that matters most.
 */

const KIND_ICONS: Record<EvidenceKind, (props: IconProps) => ReactNode> = {
  image: (props) => <ImageIcon {...props} />,
  video: (props) => <VideoIcon {...props} />,
  document: (props) => <DocumentIcon {...props} />,
};

export interface EvidenceVaultScreenProps {
  /** Storage for the sealed records and file bytes. `null` only while locked. */
  readonly vault: VaultStore | null;
  readonly onBack: () => void;
  readonly onLock: () => void;
}

export function EvidenceVaultScreen({ vault, onBack, onLock }: EvidenceVaultScreenProps) {
  const [items, setItems] = useState<readonly EvidenceItem[]>([]);
  const [phase, setPhase] = useState<'opening' | 'ready'>('opening');
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // Object URLs, keyed by file, for the images that can be shown as pictures.
  const [previews, setPreviews] = useState<Readonly<Record<string, string>>>({});
  // The one file currently open full-screen, and the URL made for its bytes.
  const [viewer, setViewer] = useState<{
    readonly item: EvidenceItem;
    readonly kind: EvidenceKind;
    readonly url: string;
    readonly textContent: string | null;
  } | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  // Held apart from state so the URL can be revoked exactly once, on close or
  // on unmount, and never while the viewer is still drawing it.
  const viewerUrl = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const openRunRef = useRef(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const store = useMemo(() => (vault === null ? null : createEvidenceStore(vault)), [vault]);

  const reload = useCallback(async (): Promise<void> => {
    const next = store === null ? [] : await store.list();
    setItems(next);
    setPhase('ready');
  }, [store]);

  // Everything on the shelf comes from storage, so a reopened vault shows what
  // was put in it and not a fresh, empty list.
  useEffect(() => {
    let cancelled = false;
    setPhase('opening');
    void (async () => {
      const next = store === null ? [] : await store.list();
      if (cancelled) {
        return;
      }
      setItems(next);
      setPhase('ready');
    })();
    return () => {
      cancelled = true;
    };
  }, [store]);

  /*
    Images are decrypted and turned into object URLs here, and every URL this
    effect created is revoked when the set of files it was made for goes away.
    A blob URL that is never revoked keeps the whole file alive in memory for
    as long as the page is open, which on a phone full of videos is not a small
    thing to leak.
  */
  useEffect(() => {
    if (store === null || items.length === 0) {
      setPreviews({});
      return;
    }
    let cancelled = false;
    const created: string[] = [];
    void (async () => {
      const next: Record<string, string> = {};
      for (const item of items) {
        if (cancelled) {
          break;
        }
        if (!isSafeRasterImage(item.mediaType)) {
          continue;
        }
        const blob = await store.openFile(item.id, item.mediaType);
        if (cancelled) {
          break;
        }
        if (blob === null) {
          continue;
        }
        const url = URL.createObjectURL(blob);
        created.push(url);
        next[item.id] = url;
      }
      if (cancelled) {
        created.forEach((url) => URL.revokeObjectURL(url));
        return;
      }
      setPreviews(next);
    })();
    return () => {
      cancelled = true;
      created.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [items, store]);

  const closeViewer = useCallback((): void => {
    openRunRef.current += 1;
    if (viewerUrl.current !== null) {
      URL.revokeObjectURL(viewerUrl.current);
      viewerUrl.current = null;
    }
    setOpeningId(null);
    setViewer(null);
  }, []);

  // Closing the area, or anything else that unmounts this screen, must not
  // leave a decrypted file alive in a blob URL nobody can reach.
  useEffect(() => {
    if (vault === null) {
      closeViewer();
    }
  }, [vault, closeViewer]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      openRunRef.current += 1;
      if (viewerUrl.current !== null) {
        URL.revokeObjectURL(viewerUrl.current);
        viewerUrl.current = null;
      }
    };
  }, []);

  /**
   * Opens one file full-screen.
   *
   * The viewer always gets its own object URL, decrypted again from the vault
   * even when a thumbnail exists, so the file being looked at cannot be broken
   * by a later reload of the shelf revoking the preview URL underneath it.
   */
  async function openItem(item: EvidenceItem): Promise<void> {
    if (store === null || openingId !== null) {
      return;
    }
    const run = (openRunRef.current += 1);
    setNotice(null);
    setOpeningId(item.id);
    const blob = await store.openFile(item.id, item.mediaType);
    if (!mountedRef.current || openRunRef.current !== run) {
      return;
    }
    if (blob === null) {
      setOpeningId(null);
      setNotice('This device would not open that file.');
      return;
    }
    const textContent = isSafePlainText(item.mediaType) ? await blob.text() : null;
    if (!mountedRef.current || openRunRef.current !== run) {
      return;
    }
    setOpeningId(null);
    // A previous URL can only exist if a close was skipped; revoke it anyway.
    if (viewerUrl.current !== null) {
      URL.revokeObjectURL(viewerUrl.current);
    }
    const url = URL.createObjectURL(blob);
    viewerUrl.current = url;
    setViewer({ item, kind: kindFor(item.mediaType), url, textContent });
  }

  /** Seals each picked file and stores it. Nothing here leaves the device. */
  async function pickFiles(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const picked = Array.from(event.target.files ?? []);
    // The same file has to be pickable twice, so the input empties itself once
    // its selection has been read.
    event.target.value = '';
    if (picked.length === 0 || store === null) {
      return;
    }

    setBusy(true);
    setNotice(null);
    const refused: string[] = [];
    const rejectedReasons: string[] = [];
    let added = 0;
    for (const file of picked) {
      const check = validateEvidenceFile(file);
      if (!check.ok) {
        rejectedReasons.push(check.message);
        continue;
      }
      if ((await store.add(file)) === null) {
        refused.push(file.name);
      } else {
        added += 1;
      }
    }
    await reload();
    setBusy(false);

    const notices: string[] = [];
    if (rejectedReasons.length > 0) {
      notices.push(rejectedReasons.join(' '));
    }
    if (refused.length > 0) {
      // A file the browser would not keep is reported by name. Quietly listing
      // it would be the same lie as a shelf entry for a file that is not there.
      notices.push(`This device would not store ${refused.join(', ')}.`);
    }
    if (notices.length > 0) {
      setNotice(notices.join(' '));
    } else if (added > 0) {
      setNotice(added === 1 ? '1 file was added.' : `${added} files were added.`);
    }
  }

  async function removeItem(id: string): Promise<void> {
    if (store === null) {
      return;
    }
    // The file on screen is about to stop existing, so it closes first.
    if (viewer !== null && viewer.item.id === id) {
      closeViewer();
    }
    setRemovingId(null);
    setNotice(null);
    const removed = await store.remove(id);
    await reload();
    if (!removed) {
      setNotice('This device would not remove that file, so it is still listed here.');
    }
  }

  const storageWarning =
    vault === null
      ? null
      : vault.canStoreFiles()
        ? vault.isPersistent()
          ? null
          : 'This browser is refusing to save. Anything added here will be lost when the app closes.'
        : 'This browser has nowhere to keep files, so nothing can be saved here.';

  const canAdd = store !== null && !busy;

  return (
    <VaultPanel wide>
      <header className="pt-safe sticky top-0 z-20 flex items-center justify-between gap-2 rounded-3xl bg-app-primary px-4 pb-3 text-app-primary-on shadow-app-header">
        <h2 className="text-lg font-semibold">Secret Evidence Vault</h2>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onBack}
            data-testid="evidence-back"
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

      <input
        ref={inputRef}
        type="file"
        multiple
        accept={EVIDENCE_ACCEPT_ATTRIBUTE}
        onChange={pickFiles}
        aria-label="Choose evidence to add"
        data-testid="evidence-file-input"
        className="sr-only"
      />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={!canAdd}
        aria-busy={busy}
        data-testid="evidence-add"
        className="flex min-h-16 w-full items-center justify-center gap-2 rounded-2xl bg-app-primary px-5 py-4 text-lg font-semibold text-app-primary-on shadow-app-card transition hover:bg-app-primary-strong active:scale-95 disabled:cursor-wait disabled:opacity-70"
      >
        <PlusIcon className="h-6 w-6" />
        {busy ? 'Adding...' : 'Add Evidence'}
      </button>

      {phase === 'opening' ? (
        <p className="text-sm text-app-secondary" data-testid="evidence-loading">
          Opening the vault...
        </p>
      ) : (
        <p className="text-sm text-app-secondary" data-testid="evidence-count">
          {items.length === 1 ? '1 item' : `${items.length} items`}
        </p>
      )}

      {phase === 'ready' && items.length === 0 ? (
        <p
          data-testid="evidence-empty"
          className="rounded-2xl border border-dashed border-app-border bg-app-surface px-4 py-12 text-center text-sm text-app-secondary"
        >
          No evidence yet. Add a photo, a video or a document and it will appear here.
        </p>
      ) : null}

      {/*
        Two across on a phone, widening to a shelf of three and then four on
        bigger screens. `min-w-0` on the card is what keeps a long file name
        from pushing the grid wider than the screen.
      */}
      {items.length === 0 ? null : (
        <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
          {items.map((item) => {
            const kind = kindFor(item.mediaType);
            const KindIcon = KIND_ICONS[kind];
            const preview = previews[item.id];
            return (
              <li
                key={item.id}
                data-testid={`evidence-item-${item.id}`}
                className="flex min-w-0 flex-col gap-2 rounded-2xl border border-app-border bg-app-surface p-3 shadow-app-card"
              >
                {removingId === item.id ? (
                  <>
                    <p className="text-xs text-app-secondary">
                      Remove {item.name}? This cannot be undone.
                    </p>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => void removeItem(item.id)}
                      data-testid={`evidence-remove-confirm-${item.id}`}
                    >
                      Remove
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setRemovingId(null)}
                      data-testid={`evidence-remove-cancel-${item.id}`}
                    >
                      Keep
                    </Button>
                  </>
                ) : (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => void openItem(item)}
                        disabled={openingId !== null}
                        aria-label={`View ${item.name}`}
                        aria-busy={openingId === item.id}
                        data-testid={`evidence-view-${item.id}`}
                        className="flex aspect-square w-full min-w-0 items-center justify-center overflow-hidden rounded-2xl bg-app-surface-muted text-app-secondary transition hover:brightness-95 active:scale-[0.99] disabled:cursor-wait disabled:opacity-70"
                      >
                        {preview === undefined ? (
                          <KindIcon className="h-8 w-8" />
                        ) : (
                          <img
                            src={preview}
                            alt=""
                            data-testid={`evidence-thumb-${item.id}`}
                            className="h-full w-full object-cover"
                          />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setRemovingId(item.id)}
                        aria-label={`Delete ${item.name}`}
                        data-testid={`evidence-remove-${item.id}`}
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-app-secondary transition-colors hover:bg-app-surface-muted hover:text-app-danger"
                      >
                        <TrashIcon className="h-5 w-5" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => void openItem(item)}
                      disabled={openingId !== null}
                      data-testid={`evidence-open-${item.id}`}
                      className="flex min-w-0 flex-col gap-1 text-left transition hover:opacity-80 active:opacity-60 disabled:opacity-70"
                    >
                      <span
                        className="line-clamp-2 break-words text-xs font-semibold text-app-text sm:text-sm"
                        title={item.name}
                      >
                        {item.name}
                      </span>
                      <span className="truncate text-xs text-app-secondary" title={`${KIND_LABELS[kind]} · ${formatBytes(item.byteSize)}`}>
                        {KIND_LABELS[kind]} · {formatBytes(item.byteSize)}
                        {openingId === item.id ? ' · Opening...' : ''}
                      </span>
                    </button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {viewer === null ? null : (
        <EvidenceViewer
          item={viewer.item}
          kind={viewer.kind}
          url={viewer.url}
          textContent={viewer.textContent}
          onClose={closeViewer}
        />
      )}

      <footer className="mt-auto flex flex-col items-center gap-1 pt-4 text-center">
        <p role="status" className="text-xs text-app-secondary" data-testid="evidence-notice">
          {notice ?? ''}
        </p>
        {storageWarning === null ? null : (
          <p className="text-xs text-app-danger" data-testid="evidence-storage-warning">
            {storageWarning}
          </p>
        )}
        <p className="text-xs text-app-secondary">
          Files are stored locally on this device. They do not leave your phone.
        </p>
        <p className="text-xs text-app-secondary">
          Each file is encrypted with your vault code before it is saved.
        </p>
      </footer>
    </VaultPanel>
  );
}
