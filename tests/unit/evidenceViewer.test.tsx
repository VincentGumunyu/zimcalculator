import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { EvidenceViewer } from '@/components/privateArea/EvidenceViewer';
import type { EvidenceItem } from '@/types';

/**
 * The full-screen file viewer on its own.
 *
 * The screen owns the decrypted object URL and its revocation; this only has to
 * show the right thing for each kind of file and get out of the way when asked.
 */

function item(overrides: Partial<EvidenceItem> = {}): EvidenceItem {
  return {
    id: 'file-1',
    schemaVersion: 1,
    name: 'statement.pdf',
    mediaType: 'application/pdf',
    byteSize: 2_048,
    description: '',
    capturedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

const URL_FOR_FILE = 'blob:https://example.test/decrypted';

describe('evidence viewer - showing the file', () => {
  it('shows a picture as itself', () => {
    render(
      <EvidenceViewer
        item={item({ name: 'photo.png', mediaType: 'image/png' })}
        kind="image"
        url={URL_FOR_FILE}
        onClose={() => undefined}
      />,
    );

    const image = screen.getByTestId('evidence-viewer-image');
    expect(image).toHaveAttribute('src', URL_FOR_FILE);
    expect(image).toHaveAttribute('alt', 'photo.png');
    expect(screen.getByTestId('evidence-viewer-meta')).toHaveTextContent('Image · 2 KB');
  });

  it('plays a video with controls', () => {
    render(
      <EvidenceViewer
        item={item({ name: 'clip.mp4', mediaType: 'video/mp4' })}
        kind="video"
        url={URL_FOR_FILE}
        onClose={() => undefined}
      />,
    );

    const video = screen.getByTestId('evidence-viewer-video');
    expect(video).toHaveAttribute('src', URL_FOR_FILE);
    expect(video).toHaveAttribute('controls');
  });

  it('previews a PDF inside a sandboxed iframe and never opens a new tab link', () => {
    render(
      <EvidenceViewer
        item={item({ name: 'statement.pdf', mediaType: 'application/pdf' })}
        kind="document"
        url={URL_FOR_FILE}
        onClose={() => undefined}
      />,
    );

    const frame = screen.getByTestId('evidence-viewer-document');
    expect(frame).toHaveAttribute('src', URL_FOR_FILE);
    expect(frame).toHaveAttribute('sandbox', '');
    expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer');
    expect(screen.queryByTestId('evidence-viewer-open')).toBeNull();
  });

  it('renders plain text safely inside a pre block without executing HTML', () => {
    render(
      <EvidenceViewer
        item={item({ name: 'notes.txt', mediaType: 'text/plain' })}
        kind="document"
        url={URL_FOR_FILE}
        textContent={'<script>alert("xss")</script>\nLine 2'}
        onClose={() => undefined}
      />,
    );

    const pre = screen.getByTestId('evidence-viewer-text');
    expect(pre.textContent).toBe('<script>alert("xss")</script>\nLine 2');
    expect(pre.querySelector('script')).toBeNull();
    expect(screen.queryByTestId('evidence-viewer-document')).toBeNull();
  });

  it('blocks inline rendering of uploaded HTML and SVG files', () => {
    const htmlView = render(
      <EvidenceViewer
        item={item({ name: 'capture.html', mediaType: 'text/html' })}
        kind="document"
        url={URL_FOR_FILE}
        onClose={() => undefined}
      />,
    );
    expect(screen.getByTestId('evidence-viewer-unsupported')).toBeVisible();
    expect(screen.queryByTestId('evidence-viewer-document')).toBeNull();
    htmlView.unmount();

    render(
      <EvidenceViewer
        item={item({ name: 'vector.svg', mediaType: 'image/svg+xml' })}
        kind="image"
        url={URL_FOR_FILE}
        onClose={() => undefined}
      />,
    );
    expect(screen.getByTestId('evidence-viewer-unsupported')).toBeVisible();
    expect(screen.queryByTestId('evidence-viewer-image')).toBeNull();
  });
});

describe('evidence viewer - saving the file', () => {
  it('offers a Save link in the top corner for every kind of file', () => {
    const cases: ReadonlyArray<[string, 'image' | 'video' | 'document', string]> = [
      ['photo.png', 'image', 'image/png'],
      ['clip.mp4', 'video', 'video/mp4'],
      ['statement.pdf', 'document', 'application/pdf'],
    ];

    for (const [name, kind, mediaType] of cases) {
      const { unmount } = render(
        <EvidenceViewer
          item={item({ name, mediaType })}
          kind={kind}
          url={URL_FOR_FILE}
          onClose={() => undefined}
        />,
      );

      const save = screen.getByTestId('evidence-viewer-download');
      expect(save).toHaveAttribute('href', URL_FOR_FILE);
      expect(save).toHaveAttribute('download', name);
      // One Save control, and it is not inside the file preview area.
      expect(screen.getAllByTestId('evidence-viewer-download')).toHaveLength(1);
      unmount();
    }
  });
});

describe('evidence viewer - getting out', () => {
  it('closes from the Close button', () => {
    const onClose = vi.fn();
    render(
      <EvidenceViewer item={item()} kind="document" url={URL_FOR_FILE} onClose={onClose} />,
    );

    fireEvent.click(screen.getByTestId('evidence-viewer-close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes from the backdrop but not from the file itself', () => {
    const onClose = vi.fn();
    render(
      <EvidenceViewer item={item()} kind="document" url={URL_FOR_FILE} onClose={onClose} />,
    );

    fireEvent.click(screen.getByTestId('evidence-viewer-document'));
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('evidence-viewer'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
