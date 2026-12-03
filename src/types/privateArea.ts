import type { EncryptedPayload, EncryptionMetadata } from './crypto';

/**
 * Envelope record for anything encrypted in the private area.
 *
 * `encrypted` holds the ciphertext. The remaining fields are deliberately
 * non-sensitive routing data needed to list, sort and migrate records without
 * unlocking them.
 */
export interface EncryptedVaultRecord<TKind extends string = string> {
  readonly id: string;
  readonly schemaVersion: number;
  readonly kind: TKind;
  readonly encrypted: EncryptedPayload;
  readonly createdAt: string;
  readonly updatedAt: string;
  /** Set when the record was soft-deleted, for later garbage collection. */
  readonly deletedAt: string | null;
}

/** A private diary entry. Plaintext exists only while the area is unlocked. */
export interface PrivateNote {
  readonly id: string;
  readonly schemaVersion: number;
  readonly title: string;
  readonly body: string;
  /** ISO timestamp the note refers to. Defaults to creation time. */
  readonly occurredAt: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/**
 * A stored evidence file. Metadata only; encrypted bytes live in a separate
 * blob record so that listing the vault never requires decryption.
 */
export interface EvidenceItem {
  readonly id: string;
  readonly schemaVersion: number;
  readonly name: string;
  readonly mediaType: string;
  readonly byteSize: number;
  /** Optional user supplied description. Encrypted with the file itself. */
  readonly description: string;
  readonly capturedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/**
 * The lock that protects the private area.
 *
 * This is the only record about the private area that exists while it is
 * locked, and it deliberately reveals as little as possible:
 *
 *  - `verifier` is a known, non-sensitive plaintext sealed with the key derived
 *    from the user's code. A code is therefore only ever *verified* by
 *    successfully authenticating this payload. No hash of the code, no copy of
 *    it, and no hint about its length are stored.
 *  - `metadata` holds only the public parameters needed to re-derive that key
 *    on a future unlock (`salt`, `iterations`, cipher names).
 *  - `wrappedVaultKey` is the random key that actually protects saved content,
 *    sealed under the code-derived key. Changing the code re-wraps this key
 *    instead of re-encrypting everything behind it.
 *
 * `EncryptionMetadata.lastUnlockedAt` is intentionally left `null` by the
 * application: a timestamp of when the area was last opened is exactly the kind
 * of evidence someone else reading the device would find useful.
 */
export interface PrivateAreaLockEnvelope {
  readonly schemaVersion: number;
  readonly metadata: EncryptionMetadata;
  readonly verifier: EncryptedPayload;
  /**
   * `null` only on a key set written before the vault key existed. The next
   * successful unlock creates one and rewrites the envelope, so saved content
   * stays readable across the change; see `lock.ts`.
   */
  readonly wrappedVaultKey: EncryptedPayload | null;
}
