'use client';

import { useEffect, useRef } from 'react';
import { CloseIcon, DownloadIcon } from '@/components/ui/icons';
import { isSafePdf, isSafePlainText, isSafeRasterImage, isSafeVideo } from '@/features/privateArea';
import type { EvidenceItem } from '@/types';
import { formatBytes, KIND_LABELS, type EvidenceKind } from './evidenceDisplay';

/**
 * The full-screen view of one stored file.
 *
 * The bytes reach this component already decrypted and turned into an object
 * URL by the screen, which owns that URL and revokes it when the viewer closes.
 * Nothing here reads storage on its own, so the plaintext exists only for as
 * long as this one file is being looked at.
 *
 * Security boundaries:
 *  - Only safe raster images render in `<img>` (never SVG).
 *  - Plain-text files render as escaped React text inside `<pre>`, never HTML.
 *  - PDFs render inside a sandboxed `<iframe>` (`sandbox=""`) so embedded
 *    scripts cannot execute in the application's origin.
 *  - Arbitrary HTML, SVG or unknown document types are never rendered inline.
 *  - Decrypted files are never opened in a separate `target="_blank"` tab,
 *    which could outlive a vault lock.
 *
 * Escape is deliberately *not* handled: it is the area's panic exit and must
 * stay one keystroke even with a file open. The backdrop, the Close button and
 * the Back browser gesture all get out without locking everything.
 */

export interface EvidenceViewerProps {
  readonly item: EvidenceItem;
  readonly kind: EvidenceKind;
  /** Object URL for the decrypted bytes, owned and revoked by the screen. */
  readonly url: string;
  /** Decoded plain text for `text/plain` items, rendered safely without HTML parsing. */
  readonly textContent?: string | null;
  readonly onClose: () => void;
}

export function EvidenceViewer({ item, kind, url, textContent = null, onClose }: EvidenceViewerProps) {
  const closeRef = useRef<HTMLButtonElement | null>(null);

  // Opening a file moves the focus into the viewer, so a screen reader reads
  // the file's name and a keyboard is already on the way out.
  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  const canShowImage = kind === 'image' && isSafeRasterImage(item.mediaType);
  const canShowVideo = kind === 'video' && isSafeVideo(item.mediaType);
  const canShowText = isSafePlainText(item.mediaType);
  const canShowPdf = isSafePdf(item.mediaType);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Viewing ${item.name}`}
      data-testid="evidence-viewer"
      onClick={onClose}
      className="fixed inset-0 z-60 flex flex-col bg-black/90 text-white backdrop-blur-sm"
    >
      <header
        className="pt-safe flex items-start justify-between gap-3 px-4 py-3"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold" title={item.name}>
            {item.name}
          </p>
          <p className="text-xs text-white/70" data-testid="evidence-viewer-meta">
            {KIND_LABELS[kind]} · {formatBytes(item.byteSize)}
          </p>
        </div>
        {/*
          Evidence is often needed somewhere else — with the police, a lawyer,
          a clinic — so saving the file to the device is one tap from here, not
          something to be found behind the preview. The same decrypted URL the
          viewer is already showing is what gets handed over; nothing leaves the
          device on its own.
        */}
        <div className="flex shrink-0 items-center gap-2">
          <a
            href={url}
            download={item.name}
            aria-label={`Save ${item.name} to this device`}
            data-testid="evidence-viewer-download"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-2xl bg-white px-3 text-sm font-semibold text-black transition active:scale-95"
          >
            <DownloadIcon className="h-5 w-5" />
            <span className="hidden sm:inline">Save</span>
          </a>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close viewer"
            data-testid="evidence-viewer-close"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/10 transition-colors hover:bg-white/20"
          >
            <CloseIcon className="h-6 w-6" />
          </button>
        </div>
      </header>

      <div
        className="flex min-h-0 flex-1 items-center justify-center px-3 pb-safe"
        onClick={(event) => event.stopPropagation()}
      >
        {canShowImage ? (
          <img
            src={url}
            alt={item.name}
            data-testid="evidence-viewer-image"
            className="max-h-full max-w-full rounded-2xl object-contain"
          />
        ) : canShowVideo ? (
          <video
            src={url}
            controls
            playsInline
            preload="metadata"
            data-testid="evidence-viewer-video"
            className="max-h-full w-full max-w-3xl rounded-2xl bg-black"
          />
        ) : canShowText ? (
          <div className="flex h-full w-full max-w-4xl flex-col gap-3">
            <pre
              data-testid="evidence-viewer-text"
              className="min-h-64 w-full flex-1 overflow-auto whitespace-pre-wrap break-words rounded-2xl border border-white/20 bg-white p-4 font-mono text-sm text-black"
            >
              {textContent ?? ''}
            </pre>
          </div>
        ) : canShowPdf ? (
          <div className="flex h-full w-full max-w-4xl flex-col gap-3">
            {/*
              Sandboxed with an empty token list (`sandbox=""`) so no scripts,
              forms or same-origin storage access can ever execute inside the
              preview frame.
            */}
            <iframe
              src={url}
              title={item.name}
              sandbox=""
              referrerPolicy="no-referrer"
              data-testid="evidence-viewer-document"
              className="min-h-64 w-full flex-1 rounded-2xl border border-white/20 bg-white"
            />
            <p className="text-center text-xs text-white/70">
              Preview is isolated for safety. If your browser does not display PDFs inside a
              sandboxed frame, use Save above to keep the file.
            </p>
          </div>
        ) : (
          <div
            data-testid="evidence-viewer-unsupported"
            className="flex max-w-md flex-col items-center gap-2 rounded-2xl border border-white/20 bg-white/10 p-6 text-center"
          >
            <p className="text-sm font-semibold text-white">
              Inline preview is disabled for this file type.
            </p>
            <p className="text-xs text-white/80">
              To protect your vault, executable or active document formats are never rendered inside
              the app. Use Save above if you need a copy on this device.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
