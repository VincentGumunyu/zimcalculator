import { SCHEMA_VERSION, type EncryptedBytes, type EncryptedPayload } from '@/types';

/**
 * Cryptography for the private area.
 *
 * Rules that this module exists to enforce:
 *
 *  - The code the user types is never stored, never logged and never hashed
 *    into storage. It is stretched with PBKDF2-SHA256 into an AES-GCM key, and
 *    a code is only ever *verified* by successfully authenticating a known
 *    ciphertext (see `lock.ts`).
 *  - Keys are imported and derived as non-extractable, so a key cannot be read
 *    out of the page and kept.
 *  - Every payload gets its own random 96-bit nonce, which is why a fresh
 *    `iv` is generated per encryption rather than reused per key.
 *  - Nothing here throws a detailed error: a wrong code and damaged ciphertext
 *    are the same failure by design, because saying which one happened would
 *    tell an observer something about the stored data.
 */

/** OWASP-recommended PBKDF2-SHA256 work factor for a locally stored secret. */
export const PBKDF2_ITERATIONS = 210_000;

/** 128 bits of salt, uniquely generated per enrollment. */
export const SALT_BYTES = 16;

/** 96 bits, the size AES-GCM expects and the size `EncryptionMetadata` records. */
export const IV_BYTES = 12;

export const KEY_LENGTH_BITS = 256;

export function isCryptoAvailable(): boolean {
  return typeof crypto !== 'undefined' && typeof crypto.subtle !== 'undefined';
}

/**
 * Copies bytes into a plain `ArrayBuffer`.
 *
 * Web Crypto's typings only accept an `ArrayBuffer`-backed view, and a
 * `Uint8Array` is not guaranteed to be one (a caller may hand us a view over a
 * `SharedArrayBuffer`). Copying once removes the whole class of problems.
 */
function toBufferSource(bytes: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return copy;
}

function utf8(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

export function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

export function randomBytes(length: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length));
}

/** Creates the base64 salt stored in `EncryptionMetadata`. */
export function createSalt(): string {
  return toBase64(randomBytes(SALT_BYTES));
}

/**
 * Stretches a code into an AES-GCM key.
 *
 * The same code and salt always produce the same key, which is the whole point:
 * it is what lets a future unlock re-derive the key without ever having stored
 * it. `iterations` is taken from the stored metadata so a key set created with
 * an older work factor stays readable after the default is raised.
 */
export async function deriveKeyFromPin(
  pin: string,
  saltBase64: string,
  iterations: number,
): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', toBufferSource(utf8(pin)), 'PBKDF2', false, [
    'deriveKey',
  ]);

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toBufferSource(fromBase64(saltBase64)),
      iterations,
      hash: 'SHA-256',
    },
    material,
    { name: 'AES-GCM', length: KEY_LENGTH_BITS },
    // `false` keeps the derived key inside the crypto implementation.
    false,
    // The derived key is a key-encryption key: it seals the verifier and it
    // wraps the random vault key that actually protects saved content, so a
    // code change only ever re-wraps that key instead of re-encrypting
    // everything behind it.
    ['encrypt', 'decrypt', 'wrapKey', 'unwrapKey'],
  );
}

/** Seals a string under `key`. The AES-GCM tag is appended to the ciphertext. */
export async function encryptString(
  key: CryptoKey,
  plaintext: string,
  aad: string | null,
): Promise<EncryptedPayload> {
  const iv = randomBytes(IV_BYTES);
  const params: AesGcmParams =
    aad === null
      ? { name: 'AES-GCM', iv: toBufferSource(iv) }
      : { name: 'AES-GCM', iv: toBufferSource(iv), additionalData: toBufferSource(utf8(aad)) };

  const ciphertext = await crypto.subtle.encrypt(params, key, toBufferSource(utf8(plaintext)));

  return {
    version: SCHEMA_VERSION,
    ciphertext: toBase64(new Uint8Array(ciphertext)),
    iv: toBase64(iv),
    aad,
  };
}

/**
 * Opens a payload sealed by `encryptString`.
 *
 * Throws when the key is wrong or the payload was tampered with. Callers must
 * treat the throw as "this code is not the right one" and never surface the
 * underlying reason.
 */
export async function decryptString(key: CryptoKey, payload: EncryptedPayload): Promise<string> {
  const params: AesGcmParams =
    payload.aad === null
      ? { name: 'AES-GCM', iv: toBufferSource(fromBase64(payload.iv)) }
      : {
          name: 'AES-GCM',
          iv: toBufferSource(fromBase64(payload.iv)),
          additionalData: toBufferSource(utf8(payload.aad)),
        };

  const plaintext = await crypto.subtle.decrypt(
    params,
    key,
    toBufferSource(fromBase64(payload.ciphertext)),
  );

  return new TextDecoder().decode(plaintext);
}

/**
 * Seals raw bytes under `key`.
 *
 * Identical to `encryptString` apart from what it is handed and what it hands
 * back: evidence files arrive as an `ArrayBuffer`, and base64 would add a third
 * again to their size for no benefit once the ciphertext is heading straight
 * into IndexedDB. The authenticated label is bound to the bytes in the same
 * place, so a file cannot be moved to another record without decryption failing.
 */
export async function encryptBytes(
  key: CryptoKey,
  plaintext: ArrayBuffer,
  aad: string | null,
): Promise<EncryptedBytes> {
  const iv = randomBytes(IV_BYTES);
  const params: AesGcmParams =
    aad === null
      ? { name: 'AES-GCM', iv: toBufferSource(iv) }
      : { name: 'AES-GCM', iv: toBufferSource(iv), additionalData: toBufferSource(utf8(aad)) };

  const ciphertext = await crypto.subtle.encrypt(params, key, plaintext);

  return {
    version: SCHEMA_VERSION,
    ciphertext,
    iv,
    aad,
  };
}

/**
 * Opens a payload sealed by `encryptBytes`.
 *
 * Throws under exactly the same conditions as `decryptString`, and callers must
 * report a failure the same way: as "this could not be opened", never as a
 * reason someone could learn from.
 */
export async function decryptBytes(key: CryptoKey, payload: EncryptedBytes): Promise<ArrayBuffer> {
  const params: AesGcmParams =
    payload.aad === null
      ? { name: 'AES-GCM', iv: toBufferSource(payload.iv) }
      : {
          name: 'AES-GCM',
          iv: toBufferSource(payload.iv),
          additionalData: toBufferSource(utf8(payload.aad)),
        };

  return crypto.subtle.decrypt(params, key, payload.ciphertext);
}

/* -------------------------------------------------------------------------- */
/* Vault key                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Binds a wrapped vault key to its purpose, so a sealed payload cannot be
 * replayed as a content record or vice versa.
 */
const VAULT_KEY_AAD = 'zimcalculator.private-area.vault-key';

/**
 * Creates the random key that protects everything saved behind the lock.
 *
 * `extractable: true` is required because the key has to be wrapped under the
 * code-derived key in order to be stored at all. It exists in the clear only
 * inside this call and while a session is open: what is persisted is the
 * wrapped form, and an unwrapped session key is imported as non-extractable
 * (see `unwrapVaultKey`), so it cannot be read out of the page.
 */
export async function createVaultKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: 'AES-GCM', length: KEY_LENGTH_BITS }, true, [
    'encrypt',
    'decrypt',
  ]);
}

/** Seals the vault key under the code-derived key. */
export async function wrapVaultKey(
  kek: CryptoKey,
  vaultKey: CryptoKey,
): Promise<EncryptedPayload> {
  const iv = randomBytes(IV_BYTES);
  const wrapped = await crypto.subtle.wrapKey('raw', vaultKey, kek, {
    name: 'AES-GCM',
    iv: toBufferSource(iv),
    additionalData: toBufferSource(utf8(VAULT_KEY_AAD)),
  });

  return {
    version: SCHEMA_VERSION,
    ciphertext: toBase64(new Uint8Array(wrapped)),
    iv: toBase64(iv),
    aad: VAULT_KEY_AAD,
  };
}

/**
 * Opens a wrapped vault key. Throws when the code-derived key is wrong, exactly
 * like `decryptString`, and callers must not distinguish the two failures.
 *
 * The key is imported non-extractable by default, so an unlocked session key
 * stays inside the crypto implementation. A code change is the one caller that
 * needs the raw key back in order to re-wrap it under the new code, and it asks
 * for `extractable: true` explicitly; it then hands the session a non-extractable
 * copy through `sealVaultKeyForSession`.
 */
export async function unwrapVaultKey(
  kek: CryptoKey,
  payload: EncryptedPayload,
  extractable = false,
): Promise<CryptoKey> {
  return crypto.subtle.unwrapKey(
    'raw',
    toBufferSource(fromBase64(payload.ciphertext)),
    kek,
    {
      name: 'AES-GCM',
      iv: toBufferSource(fromBase64(payload.iv)),
      additionalData: toBufferSource(utf8(payload.aad ?? VAULT_KEY_AAD)),
    },
    { name: 'AES-GCM', length: KEY_LENGTH_BITS },
    extractable,
    ['encrypt', 'decrypt'],
  );
}

/**
 * Re-imports an extractable vault key as the non-extractable session key.
 *
 * Used after a code change, where the vault key must briefly exist in an
 * extractable form so it can be re-wrapped under the new code. The reference
 * handed to the rest of the application is always the non-extractable one, so
 * "the key cannot be written out of the page" holds for every session,
 * including the one a code change opens.
 */
export async function sealVaultKeyForSession(key: CryptoKey): Promise<CryptoKey> {
  const raw = await crypto.subtle.exportKey('raw', key);
  return crypto.subtle.importKey(
    'raw',
    raw,
    { name: 'AES-GCM', length: KEY_LENGTH_BITS },
    false,
    ['encrypt', 'decrypt'],
  );
}

