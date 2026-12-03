/**
 * How a stored file is described on screen.
 *
 * Kept apart from the screen and the viewer so the two agree on what counts as
 * a picture, a video or a document, and on how a byte count is written.
 */

import { isSafeRasterImage, isSafeVideo } from '@/features/privateArea';

export type EvidenceKind = 'image' | 'video' | 'document';

export function kindFor(mediaType: string): EvidenceKind {
  // SVG (`image/svg+xml`) is active XML that can contain scripts; never classify
  // it as a safe raster image.
  if (isSafeRasterImage(mediaType)) {
    return 'image';
  }
  if (isSafeVideo(mediaType)) {
    return 'video';
  }
  return 'document';
}

export const KIND_LABELS: Record<EvidenceKind, string> = {
  image: 'Image',
  video: 'Video',
  document: 'Document',
};

/** Sizes are read at a glance here, so they are rounded rather than exact. */
export function formatBytes(bytes: number): string {
  if (bytes >= 1_000_000) {
    return `${(bytes / 1_000_000).toFixed(1)} MB`;
  }
  if (bytes >= 1_000) {
    return `${Math.round(bytes / 1_000)} KB`;
  }
  return `${bytes} B`;
}
