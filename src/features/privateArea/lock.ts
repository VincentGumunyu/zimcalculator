import { nowIso } from '@/lib/utils';
import {
  SCHEMA_VERSION,
  type EncryptionMetadata,
  type PrivateAreaLockEnvelope,
} from '@/types';
import {
  PBKDF2_ITERATIONS,
  createSalt,
  createVaultKey,
  decryptString,
  deriveKeyFromPin,
  encryptString,
  isCryptoAvailable,
  sealVaultKeyForSession,
  unwrapVaultKey,
  wrapVaultKey,
} from './crypto';
import { createLocalStorageLockRepository } from './localStorageRepository';
import { isValidNewPin, isValidPin, type PrivateAreaLockRepository } from './types';

/**
 * Enrolling, unlocking and changing the private-area code.
 *
 * The code is never stored. What is stored is a short, non-sensitive phrase
 * sealed with the key the code derives, which means:
 *
 *  - a correct code is proven by successfully authenticating that payload;
 *  - a wrong code fails to decrypt, and looks exactly like damaged ciphertext;
 *  - nothing on the device contains the code, its length, or a hash of it.
 *
 * Work factor is the primary offline throttle, paired only with a short
 * progressive in-memory cooldown after consecutive failed unlock attempts in
 * the same session. The cooldown counter is never persisted: a stored counter
 * would leave a record of failed attempts on a device someone else may read,
 * and an in-memory cooldown does not prevent offline brute-force attacks.
 */

/** The phrase sealed under the code-derived key, used purely as a verifier. */
export const VERIFIER_PLAINTEXT = 'zimcalculator.private-area.verifier.v1';

/** Binds the verifier to this purpose, so a sealed payload cannot be replayed. */
const VERIFIER_AAD = 'zimcalculator.private-area.verifier';

/**
 * Progressive in-memory cooldowns (in milliseconds) after consecutive failed
 * unlock attempts in the current session.
 *
 * The first two wrong guesses incur no cooldown so an honest typo is not
 * penalised; subsequent wrong guesses apply an escalating cooldown held only in
 * memory (never written to storage). This slows interactive guessing in one
 * open session; it does not stop offline brute-force attacks against copied
 * storage.
 */
export const FAILED_UNLOCK_BACKOFF_MS = [0, 0, 1_000, 2_000, 4_000, 8_000, 15_000] as const;

export type EnrollOutcome = 'enrolled' | 'rejected' | 'unavailable';
export type UnlockOutcome = 'unlocked' | 'rejected' | 'not-enrolled' | 'unavailable';
export type ChangePinOutcome = 'changed' | 'rejected' | 'not-enrolled' | 'unavailable';

export interface PrivateAreaLockApi {
  /** `true` once a code exists on this device. */
  isEnrolled(): boolean;
  /** Creates the code. Refused when one already exists. */
  enroll(pin: string): Promise<EnrollOutcome>;
  /** `'unlocked'` only when the code authenticated the stored verifier. */
  unlock(pin: string): Promise<UnlockOutcome>;
  changePin(currentPin: string, nextPin: string): Promise<ChangePinOutcome>;
  /**
   * The key that protects saved content, or `null` while the area is closed.
   *
   * Held in memory only. It is not extractable, so it cannot be written out of
   * the page; dropping the reference is what closing the area means.
   */
  getVaultKey(): CryptoKey | null;
  /** Drops the session key. Nothing that is saved is affected. */
  endSession(): void;
  /** Removes the code from this device. See `PrivateAreaScreen` for the warning. */
  forget(): void;
}

export interface PrivateAreaLockOptions {
  /**
   * Key-derivation work factor. Exposed so tests can run a slower-than-useful
   * KDF cheaply; production always uses `PBKDF2_ITERATIONS`, and a test asserts
   * that the default is never quietly lowered.
   */
  readonly iterations?: number;
  /** Clock source for deterministic testing of the in-memory unlock cooldown. */
  readonly now?: () => number;
  /** Cooldown schedule in milliseconds after each consecutive failed unlock. */
  readonly backoffScheduleMs?: readonly number[];
}

export function createPrivateAreaLock(
  repository: PrivateAreaLockRepository = createLocalStorageLockRepository(),
  options: PrivateAreaLockOptions = {},
): PrivateAreaLockApi {
  const iterations = options.iterations ?? PBKDF2_ITERATIONS;
  const now = options.now ?? (() => Date.now());
  const backoffScheduleMs = options.backoffScheduleMs ?? FAILED_UNLOCK_BACKOFF_MS;

  /**
   * The vault key for the current session, or `null` while the area is closed.
   *
   * A `CryptoKey` cannot be serialised out of the page, so "locking" is exactly
   * this reference being dropped: nothing has to be wiped from anywhere else.
   */
  let sessionKey: CryptoKey | null = null;
  let consecutiveFailures = 0;
  let backoffUntilMs = 0;

  function resetBackoff(): void {
    consecutiveFailures = 0;
    backoffUntilMs = 0;
  }

  function recordFailedAttempt(at: number): void {
    consecutiveFailures += 1;
    if (backoffScheduleMs.length === 0) {
      backoffUntilMs = 0;
      return;
    }
    const index = Math.min(consecutiveFailures - 1, backoffScheduleMs.length - 1);
    const delayMs = backoffScheduleMs[index] ?? 0;
    backoffUntilMs = delayMs > 0 ? at + delayMs : 0;
  }

  function createMetadata(): EncryptionMetadata {
    return {
      schemaVersion: SCHEMA_VERSION,
      kdf: 'PBKDF2-SHA256',
      iterations,
      // A fresh salt on every enrollment, including a code change: reusing a
      // salt across two codes would let anyone who saw the old ciphertext
      // compare derivations from the same base.
      salt: createSalt(),
      keyLength: 256,
      cipher: 'AES-GCM',
      nonceLength: 96,
      createdAt: nowIso(),
      // Intentionally never set: see `PrivateAreaLockEnvelope`.
      lastUnlockedAt: null,
    };
  }

  /** Writes a fresh envelope, sealing a newly created vault key under `pin`. */
  async function writeEnvelope(pin: string, vaultKey: CryptoKey): Promise<boolean> {
    const metadata = createMetadata();
    const kek = await deriveKeyFromPin(pin, metadata.salt, iterations);
    const verifier = await encryptString(kek, VERIFIER_PLAINTEXT, VERIFIER_AAD);

    return repository.save({
      schemaVersion: SCHEMA_VERSION,
      metadata,
      verifier,
      // The vault key is only ever persisted in this sealed form.
      wrappedVaultKey: await wrapVaultKey(kek, vaultKey),
    });
  }

  /**
   * Derives the key-encryption key for `pin` and proves it against the stored
   * verifier.
   *
   * Returns `null` for a wrong code and throws for nothing: a wrong code, a
   * truncated envelope and a tampered verifier all end here as the same
   * answer, because telling them apart would tell an observer something.
   */
  async function deriveAndVerify(
    pin: string,
    envelope: PrivateAreaLockEnvelope,
  ): Promise<CryptoKey | null> {
    try {
      const kek = await deriveKeyFromPin(pin, envelope.metadata.salt, envelope.metadata.iterations);
      const plaintext = await decryptString(kek, envelope.verifier);
      return plaintext === VERIFIER_PLAINTEXT ? kek : null;
    } catch {
      return null;
    }
  }

  /**
   * Unwraps the stored vault key, creating one when the envelope predates it.
   *
   * Adoption cannot lock anybody out: the code that just authenticated still
   * derives a working key from the rewritten envelope.
   */
  async function openVaultKey(
    pin: string,
    kek: CryptoKey,
    envelope: PrivateAreaLockEnvelope,
    extractable = false,
  ): Promise<CryptoKey> {
    if (envelope.wrappedVaultKey === null) {
      const created = await createVaultKey();
      if (!(await writeEnvelope(pin, created))) {
        throw new Error('vault key could not be stored');
      }
      // Match `unwrapVaultKey`: callers that only need a session key must
      // receive a non-extractable copy.
      return extractable ? created : sealVaultKeyForSession(created);
    }
    return unwrapVaultKey(kek, envelope.wrappedVaultKey, extractable);
  }

  return {
    isEnrolled(): boolean {
      return repository.load() !== null;
    },

    async enroll(pin: string): Promise<EnrollOutcome> {
      if (!isValidNewPin(pin) || !isCryptoAvailable()) {
        return 'unavailable';
      }
      if (repository.load() !== null) {
        // Replacing an existing code would silently orphan everything already
        // saved behind it, so this is refused. Changing it is `changePin`.
        return 'rejected';
      }
      try {
        const vaultKey = await createVaultKey();
        if (!(await writeEnvelope(pin, vaultKey))) {
          return 'unavailable';
        }
        // Enrolling opens the area, so replace the extractable setup key with
        // a non-extractable session key before handing it to the UI.
        sessionKey = await sealVaultKeyForSession(vaultKey);
        resetBackoff();
        return 'enrolled';
      } catch {
        return 'unavailable';
      }
    },

    async unlock(pin: string): Promise<UnlockOutcome> {
      if (!isCryptoAvailable()) {
        return 'unavailable';
      }

      const envelope = repository.load();
      if (envelope === null) {
        return 'not-enrolled';
      }
      if (!isValidPin(pin)) {
        return 'rejected';
      }

      // A failed attempt must never leave a key from an earlier session behind.
      sessionKey = null;

      const attemptAt = now();
      if (attemptAt < backoffUntilMs) {
        return 'rejected';
      }

      // The full derivation runs for a wrong code as well, so guessing costs
      // the same as succeeding and timing reveals nothing.
      const kek = await deriveAndVerify(pin, envelope);
      if (kek === null) {
        recordFailedAttempt(now());
        return 'rejected';
      }

      try {
        sessionKey = await openVaultKey(pin, kek, envelope);
      } catch {
        // The code was right but the stored vault key could not be opened, so
        // nothing can be read. That is "unavailable", not a wrong code.
        return 'unavailable';
      }
      resetBackoff();
      return 'unlocked';
    },

    async changePin(currentPin: string, nextPin: string): Promise<ChangePinOutcome> {
      if (!isValidNewPin(nextPin) || !isCryptoAvailable()) {
        return 'unavailable';
      }

      const envelope = repository.load();
      if (envelope === null) {
        return 'not-enrolled';
      }

      const kek = await deriveAndVerify(currentPin, envelope);
      if (kek === null) {
        return 'rejected';
      }

      try {
        // The vault key itself never changes. Re-wrapping it under the new code
        // is the whole operation, so nothing saved has to be rewritten and a
        // longer code cannot strand existing records. The key has to come back
        // extractable here precisely so it can be wrapped again, then it is
        // re-imported non-extractable for the session.
        const vaultKey = await openVaultKey(currentPin, kek, envelope, true);
        if (!(await writeEnvelope(nextPin, vaultKey))) {
          return 'unavailable';
        }
        sessionKey = await sealVaultKeyForSession(vaultKey);
        resetBackoff();
        return 'changed';
      } catch {
        return 'unavailable';
      }
    },

    getVaultKey(): CryptoKey | null {
      return sessionKey;
    },

    endSession(): void {
      sessionKey = null;
    },

    forget(): void {
      repository.clear();
      sessionKey = null;
      resetBackoff();
    },
  };
}
