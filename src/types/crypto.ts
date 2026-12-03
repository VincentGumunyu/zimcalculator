/**
 * Cryptography metadata types.
 *
 * These types describe public parameters only. Derived keys, passphrases and
 * plaintext have no representation here on purpose: they must never be
 * persisted or logged.
 */

/** Key derivation parameters, stored so future key sets stay readable. */
export interface EncryptionMetadata {
  readonly schemaVersion: number;
  /** Identifier of the key derivation function, e.g. `PBKDF2-SHA256`. */
  readonly kdf: 'PBKDF2-SHA256';
  /** Iteration count actually used when this key set was created. */
  readonly iterations: number;
  /** Base64 encoded, uniquely generated 16-byte salt. */
  readonly salt: string;
  /** AES key length in bits. */
  readonly keyLength: 256;
  /** Identifier of the wrapping cipher. */
  readonly cipher: 'AES-GCM';
  /** Nonce length in bits, fixed at 96 for `AES-GCM`. */
  readonly nonceLength: 96;
  readonly createdAt: string;
  readonly lastUnlockedAt: string | null;
}

/**
 * A value that has been encrypted and is safe to persist.
 *
 * `iv` is a unique nonce per encryption operation. `aad` is an optional
 * authenticated context label (for example the record id) and is never secret.
 */
export interface EncryptedPayload {
  readonly version: number;
  /** Base64 encoded ciphertext, with the AES-GCM tag appended. */
  readonly ciphertext: string;
  /** Base64 encoded unique 96-bit initialisation vector. */
  readonly iv: string;
  /** Optional additional authenticated data label. */
  readonly aad: string | null;
}

/**
 * The same sealed value, for content that is too large to be a string.
 *
 * Evidence files are stored in IndexedDB, which keeps bytes as bytes, so their
 * ciphertext stays binary instead of taking the 33% base64 cost that a
 * `EncryptedPayload` would impose on a multi-megabyte video. The fields mean
 * exactly what they mean above; only their representation differs.
 */
export interface EncryptedBytes {
  readonly version: number;
  /** Binary ciphertext, with the AES-GCM tag appended. */
  readonly ciphertext: ArrayBuffer;
  /** Unique 96-bit initialisation vector. */
  readonly iv: Uint8Array;
  /** Optional additional authenticated data label. */
  readonly aad: string | null;
}
