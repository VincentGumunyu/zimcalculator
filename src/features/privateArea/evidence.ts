/**
 * The evidence vault.
 *
 * A file reaches this module from the picker, is sealed, and is split in two
 * places: the metadata the shelf is drawn from goes into the vault's encrypted
 * record list, and the bytes go into IndexedDB under the same id. Listing the
 * vault therefore reads only the small records, and a thumbnail is the only
 * thing that ever asks for a file back.
 *
 * Nothing here decides whether a file exists. A save that did not reach storage
 * returns `null` and its bytes are cleaned up, because a shelf entry for a file
 * that is not there is precisely the lie this screen is built to avoid.
 */

import { createId, nowIso } from '@/lib/utils';
import { isEvidenceItem } from '@/lib/validation/guards';
import { SCHEMA_VERSION, type EvidenceItem } from '@/types';
import type { VaultStore } from './vaultStore';

/** Vault record kind owned by this feature. */
export const EVIDENCE_ITEM_KIND = 'evidence-item';

/**
 * Upper bound on a single uploaded file (50 MB).
 *
 * Files are read into an `ArrayBuffer` before AES-GCM encryption, so bounding
 * upload size prevents out-of-memory crashes on lower-memory Android phones.
 */
export const MAX_EVIDENCE_FILE_BYTES = 50 * 1024 * 1024;

/**
 * MIME types allowed for encrypted evidence storage.
 *
 * Active web formats (`text/html`, `image/svg+xml`, `application/javascript`,
 * `text/xml`, etc.) are deliberately excluded so uploaded files can never carry
 * executable scripts under the application's origin.
 */
export const SAFE_RASTER_IMAGE_TYPES = new Set<string>([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/heic',
  'image/heif',
  'image/bmp',
]);

export const SAFE_VIDEO_TYPES = new Set<string>([
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/3gpp',
  'video/ogg',
]);

export const SAFE_DOCUMENT_TYPES = new Set<string>(['application/pdf', 'text/plain']);

const BLOCKED_EXTENSIONS = new Set<string>([
  '.html',
  '.htm',
  '.xhtml',
  '.svg',
  '.svgz',
  '.js',
  '.mjs',
  '.cjs',
  '.xml',
  '.xsl',
  '.xslt',
  '.exe',
  '.bat',
  '.cmd',
  '.sh',
  '.ps1',
  '.apk',
  '.msi',
  '.scr',
]);

export const EVIDENCE_ACCEPT_ATTRIBUTE = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'application/pdf',
  'text/plain',
].join(',');

function normaliseMediaType(mediaType: string): string {
  return mediaType.split(';')[0]?.trim().toLowerCase() ?? '';
}

function fileExtension(name: string): string {
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || dot === name.length - 1) {
    return '';
  }
  return name.slice(dot).toLowerCase();
}

export function isSafeRasterImage(mediaType: string): boolean {
  return SAFE_RASTER_IMAGE_TYPES.has(normaliseMediaType(mediaType));
}

export function isSafeVideo(mediaType: string): boolean {
  return SAFE_VIDEO_TYPES.has(normaliseMediaType(mediaType));
}

export function isSafePdf(mediaType: string): boolean {
  return normaliseMediaType(mediaType) === 'application/pdf';
}

export function isSafePlainText(mediaType: string): boolean {
  return normaliseMediaType(mediaType) === 'text/plain';
}

export type EvidenceValidationResult =
  | { readonly ok: true; readonly mediaType: string }
  | {
      readonly ok: false;
      readonly reason: 'empty' | 'too-large' | 'unsupported-type';
      readonly message: string;
    };

/**
 * Validates a picked file before reading its bytes into memory or encrypting it.
 *
 * Checks both the declared MIME type and filename extension so active HTML/SVG/
 * script files cannot slip through under a spoofed or missing MIME type.
 */
export function validateEvidenceFile(file: Pick<File, 'name' | 'type' | 'size'>): EvidenceValidationResult {
  if (file.size <= 0) {
    return {
      ok: false,
      reason: 'empty',
      message: `${file.name} is empty and was not saved.`,
    };
  }
  if (file.size > MAX_EVIDENCE_FILE_BYTES) {
    return {
      ok: false,
      reason: 'too-large',
      message: `${file.name} exceeds the 50 MB limit and was not saved.`,
    };
  }
  const ext = fileExtension(file.name);
  if (ext !== '' && BLOCKED_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      reason: 'unsupported-type',
      message: `${file.name} is not an allowed file type for safety reasons.`,
    };
  }
  const mediaType = normaliseMediaType(file.type);
  const allowed =
    SAFE_RASTER_IMAGE_TYPES.has(mediaType) ||
    SAFE_VIDEO_TYPES.has(mediaType) ||
    SAFE_DOCUMENT_TYPES.has(mediaType);

  if (!allowed) {
    return {
      ok: false,
      reason: 'unsupported-type',
      message: `${file.name} is not a supported photo, video, PDF or plain-text file.`,
    };
  }
  return { ok: true, mediaType };
}

/**
 * Authenticated label for a file's bytes.
 *
 * Deliberately not the `${kind}:${id}` label a record uses. Sharing the label
 * would let a sealed blob be replayed as a record payload of the same id, and
 * the point of the label is that a payload opens under exactly one purpose.
 */
function fileLabel(id: string): string {
  return `evidence-file:${id}`;
}

export interface EvidenceStore {
  /** Metadata of every stored file, newest first. Never reads a file. */
  list(): Promise<readonly EvidenceItem[]>;
  /** Seals and stores a picked file. `null` when nothing was stored. */
  add(file: File): Promise<EvidenceItem | null>;
  /** Removes a file and its bytes. `false` when the record survived. */
  remove(id: string): Promise<boolean>;
  /** Decrypts a file back into a blob, or `null` when it cannot be opened. */
  openFile(id: string, mediaType: string): Promise<Blob | null>;
}

export function createEvidenceStore(vault: VaultStore): EvidenceStore {
  return {
    async list(): Promise<readonly EvidenceItem[]> {
      const records = await vault.list<unknown>(EVIDENCE_ITEM_KIND);
      return records.filter(isEvidenceItem).sort((left, right) => {
        if (left.createdAt === right.createdAt) {
          return 0;
        }
        // Newest first, so what was just added is where the eye already is.
        return left.createdAt < right.createdAt ? 1 : -1;
      });
    },

    async add(file: File): Promise<EvidenceItem | null> {
      const validation = validateEvidenceFile(file);
      if (!validation.ok) {
        return null;
      }

      const id = createId();

      let bytes: ArrayBuffer;
      try {
        bytes = await file.arrayBuffer();
      } catch {
        return null;
      }

      // The bytes go in first. A record written first would describe a file
      // that the very next line might fail to store.
      if (!(await vault.putFile(id, bytes, fileLabel(id)))) {
        return null;
      }

      const at = nowIso();
      const item: EvidenceItem = {
        id,
        schemaVersion: SCHEMA_VERSION,
        name: file.name,
        mediaType: validation.mediaType,
        byteSize: file.size,
        description: '',
        capturedAt: null,
        createdAt: at,
        updatedAt: at,
      };

      if ((await vault.put(EVIDENCE_ITEM_KIND, item, id)) === null) {
        // Leaving the bytes behind would be a copy of a file the vault does
        // not know about: it could never be listed, opened or deleted.
        await vault.removeFile(id);
        return null;
      }

      // Exactly the record that was sealed, so the caller sees what `list()`
      // will read back rather than a second, differently-timed copy.
      return item;
    },

    async remove(id: string): Promise<boolean> {
      // Bytes first. If IndexedDB refuses to erase the blob, keep the metadata
      // record so the file is never orphaned silently on disk.
      const bytesRemoved = await vault.removeFile(id);
      if (!bytesRemoved) {
        return false;
      }
      return vault.remove(EVIDENCE_ITEM_KIND, id);
    },

    async openFile(id: string, mediaType: string): Promise<Blob | null> {
      const bytes = await vault.getFile(id, fileLabel(id));
      if (bytes === null) {
        return null;
      }
      // The type has to come from the sealed metadata: the blob store keeps
      // ciphertext, which has no useful media type of its own.
      return new Blob([bytes], { type: mediaType });
    },
  };
}
