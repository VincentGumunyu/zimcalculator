import type { PrivateAreaLockEnvelope } from '@/types';

/**
 * Private area - shared constants and the persistence boundary.
 *
 * Nothing in this module is allowed to depend on React or on the calculator:
 * the code that decides whether the area opens is pure, and the code that
 * verifies a code is storage-agnostic, so both can be tested directly.
 */

/** Versioned storage key for the lock envelope. */
export const PRIVATE_AREA_LOCK_STORAGE_KEY = 'zimcalculator.privateArea.lock.v1';

/**
 * Versioned storage key for everything sealed behind the lock.
 *
 * Records are small, encrypted, and written one at a time, so they live in the
 * same synchronous store as the calculator. Evidence *files* are the exception
 * and will use IndexedDB blobs; text records do not need it.
 */
export const VAULT_STORAGE_KEY = 'zimcalculator.privateArea.vault.v1';

/**
 * IndexedDB location of sealed evidence file bytes.
 *
 * A file is far too large for the record list above, and IndexedDB is the only
 * storage a browser gives us that keeps a byte as a byte. The name is versioned
 * for the same reason the keys above are: a future layout can be recognised
 * rather than silently mixed with this one.
 */
export const FILE_DB_NAME = 'zimcalculator.privateArea.files.v1';
export const FILE_STORE_NAME = 'files';

/**
 * Length bounds for a code.
 *
 * - `PIN_MIN_LENGTH` (4) is kept for unlocking existing legacy 4–5 digit vaults
 *   so existing users never lose access to their encrypted data, and so bare
 *   4–12 digit numbers are excluded from plaintext calculator history.
 * - `NEW_PIN_MIN_LENGTH` (6) is enforced for new enrollments and PIN changes to
 *   substantially enlarge the guessing search space.
 * - `PIN_MAX_LENGTH` (12) allows stronger numeric passcodes while fitting safely
 *   within JavaScript integer precision on the keypad.
 */
export const PIN_MIN_LENGTH = 4;
export const NEW_PIN_MIN_LENGTH = 6;
export const PIN_MAX_LENGTH = 12;

/** Codes accepted when unlocking (includes existing legacy 4–5 digit vaults). */
export const PIN_PATTERN = new RegExp(`^\\d{${PIN_MIN_LENGTH},${PIN_MAX_LENGTH}}$`);

/** Codes accepted when creating a new vault PIN or changing an existing PIN. */
export const NEW_PIN_PATTERN = new RegExp(`^\\d{${NEW_PIN_MIN_LENGTH},${PIN_MAX_LENGTH}}$`);

export function isValidPin(value: string): boolean {
  return PIN_PATTERN.test(value);
}

export function isValidNewPin(value: string): boolean {
  return NEW_PIN_PATTERN.test(value);
}

/**
 * Window in which a repeated identical entry is read as "create your code".
 *
 * Two deliberate entries of the same four-to-eight digit number inside this
 * window cannot happen by accident, which is what makes the enrollment gesture
 * undiscoverable from ordinary calculator use.
 */
export const ENROLLMENT_CONFIRM_WINDOW_MS = 120_000;

export interface PrivateAreaLockRepository {
  /** Returns the stored envelope, or `null` when nothing is enrolled. */
  load(): PrivateAreaLockEnvelope | null;
  /** Persists the envelope. Returns `false` when storage refused the write. */
  save(envelope: PrivateAreaLockEnvelope): boolean;
  /** Removes the envelope. */
  clear(): void;
  /** `false` when the browser refuses persistent storage. */
  isPersistent(): boolean;
}
