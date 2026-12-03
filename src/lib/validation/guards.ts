import type {
  CalculatorHistoryEntry,
  EncryptedBytes,
  EncryptedPayload,
  EncryptedVaultRecord,
  EncryptionMetadata,
  EvidenceItem,
  PrivateAreaLockEnvelope,
  PrivateNote,
} from '@/types';

/**
 * Explicit runtime validation for records read back from device storage.
 *
 * Nothing read from storage is trusted: a record written by an older build, a
 * partially written record or a hand-edited value must be detected here and
 * dropped rather than allowed to reach the UI as a broken object.
 */

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

export function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function isIsoTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0) {
    return false;
  }
  const parsed = new Date(value);
  return !Number.isNaN(parsed.getTime());
}

export function isBoolean(value: unknown): value is boolean {
  return typeof value === 'boolean';
}

export function oneOf<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value);
}

/** Validates a calculator history entry as read from device storage. */
export function isCalculatorHistoryEntry(value: unknown): value is CalculatorHistoryEntry {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isNonEmptyString(value['id']) &&
    isPositiveInteger(value['schemaVersion']) &&
    isNonEmptyString(value['expression']) &&
    typeof value['result'] === 'string' &&
    typeof value['value'] === 'string' &&
    isIsoTimestamp(value['createdAt'])
  );
}

/** Validates the public key-derivation parameters of an encrypted record. */
export function isEncryptionMetadata(value: unknown): value is EncryptionMetadata {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isPositiveInteger(value['schemaVersion']) &&
    value['kdf'] === 'PBKDF2-SHA256' &&
    isPositiveInteger(value['iterations']) &&
    isNonEmptyString(value['salt']) &&
    value['keyLength'] === 256 &&
    value['cipher'] === 'AES-GCM' &&
    value['nonceLength'] === 96 &&
    isIsoTimestamp(value['createdAt']) &&
    (value['lastUnlockedAt'] === null || isIsoTimestamp(value['lastUnlockedAt']))
  );
}

/** Validates a sealed payload. The ciphertext itself is never interpreted here. */
export function isEncryptedPayload(value: unknown): value is EncryptedPayload {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isPositiveInteger(value['version']) &&
    isNonEmptyString(value['ciphertext']) &&
    isNonEmptyString(value['iv']) &&
    (value['aad'] === null || typeof value['aad'] === 'string')
  );
}

/**
 * The realm-agnostic form of `value instanceof ArrayBuffer`.
 *
 * A value that has been through IndexedDB's structured clone is a genuine
 * `ArrayBuffer` but not an instance of any one realm's constructor, so
 * `instanceof` would reject exactly the records this guard is meant to accept.
 * The tag is read through `Object.prototype`, which no record can replace.
 */
function isArrayBuffer(value: unknown): value is ArrayBuffer {
  return Object.prototype.toString.call(value) === '[object ArrayBuffer]';
}

/** The realm-agnostic form of `value instanceof Uint8Array`. */
function isUint8Array(value: unknown): value is Uint8Array {
  return (
    ArrayBuffer.isView(value) && Object.prototype.toString.call(value) === '[object Uint8Array]'
  );
}

/**
 * Validates a sealed blob read back from IndexedDB.
 *
 * A record that fails this check is dropped rather than decrypted with a guess,
 * which is the same rule the string payloads follow. The nonce length is
 * checked here as a literal, matching `nonceLength` above, so this module keeps
 * its single dependency on the shared types.
 */
export function isEncryptedBytes(value: unknown): value is EncryptedBytes {
  if (!isRecord(value)) {
    return false;
  }
  const iv = value['iv'];
  return (
    isPositiveInteger(value['version']) &&
    isUint8Array(iv) &&
    iv.byteLength === 12 &&
    isArrayBuffer(value['ciphertext']) &&
    (value['aad'] === null || typeof value['aad'] === 'string')
  );
}

/**
 * Validates the private-area lock envelope.
 *
 * A payload that fails this check is treated as "no lock enrolled": the area
 * stays closed rather than failing open on a partially written record.
 */
export function isPrivateAreaLockEnvelope(value: unknown): value is PrivateAreaLockEnvelope {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isPositiveInteger(value['schemaVersion']) &&
    isEncryptionMetadata(value['metadata']) &&
    isEncryptedPayload(value['verifier']) &&
    // `null` is a valid value: an envelope written before the vault key
    // existed. It is upgraded on the next successful unlock.
    (value['wrappedVaultKey'] === null || isEncryptedPayload(value['wrappedVaultKey']))
  );
}

/**
 * Validates one encrypted vault record.
 *
 * Only the routing fields are checked: the ciphertext is never interpreted
 * here, and a record that fails this check is dropped rather than decrypted
 * with a guess.
 */
export function isEncryptedVaultRecord(value: unknown): value is EncryptedVaultRecord {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isNonEmptyString(value['id']) &&
    isPositiveInteger(value['schemaVersion']) &&
    isNonEmptyString(value['kind']) &&
    isEncryptedPayload(value['encrypted']) &&
    isIsoTimestamp(value['createdAt']) &&
    isIsoTimestamp(value['updatedAt']) &&
    (value['deletedAt'] === null || isIsoTimestamp(value['deletedAt']))
  );
}

/**
 * Validates the metadata of a stored evidence file.
 *
 * A file whose metadata is damaged is dropped rather than listed: a tile is
 * about to offer the user a delete button for it, and offering that on a name
 * nobody can read back would be worse than an empty shelf.
 */
export function isEvidenceItem(value: unknown): value is EvidenceItem {
  if (!isRecord(value)) {
    return false;
  }
  const capturedAt = value['capturedAt'];
  return (
    isNonEmptyString(value['id']) &&
    isPositiveInteger(value['schemaVersion']) &&
    isNonEmptyString(value['name']) &&
    isNonEmptyString(value['mediaType']) &&
    isFiniteNumber(value['byteSize']) &&
    value['byteSize'] >= 0 &&
    typeof value['description'] === 'string' &&
    (capturedAt === null || isIsoTimestamp(capturedAt)) &&
    isIsoTimestamp(value['createdAt']) &&
    isIsoTimestamp(value['updatedAt'])
  );
}

/**
 * Validates a stored diary entry.
 *
 * A note whose fields are damaged is dropped rather than listed. The diary is
 * where someone writes down what happened to them, so a card showing a date
 * with the words missing — or words with no date — is worse than showing
 * nothing at all.
 */
export function isPrivateNote(value: unknown): value is PrivateNote {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isNonEmptyString(value['id']) &&
    isPositiveInteger(value['schemaVersion']) &&
    typeof value['title'] === 'string' &&
    typeof value['body'] === 'string' &&
    isIsoTimestamp(value['occurredAt']) &&
    isIsoTimestamp(value['createdAt']) &&
    isIsoTimestamp(value['updatedAt'])
  );
}

/** Filters an unknown array down to valid entries, discarding the rest. */
export function filterValid<T>(value: unknown, guard: (candidate: unknown) => candidate is T): T[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter(guard);
}
