import { describe, expect, it } from 'vitest';
import { isPrivateAreaLockEnvelope } from '@/lib/validation/guards';
import {
  FAILED_UNLOCK_BACKOFF_MS,
  PBKDF2_ITERATIONS,
  PRIVATE_AREA_LOCK_STORAGE_KEY,
  VERIFIER_PLAINTEXT,
  createLocalStorageLockRepository,
  createPrivateAreaLock,
  createSalt,
  createVaultKey,
  decryptString,
  deriveKeyFromPin,
  encryptString,
  fromBase64,
  toBase64,
  wrapVaultKey,
  type PrivateAreaLockRepository,
} from '@/features/privateArea';
import { SCHEMA_VERSION, type PrivateAreaLockEnvelope } from '@/types';

/**
 * The private-area lock, against the real Web Crypto implementation.
 *
 * `TEST_ITERATIONS` keeps these tests fast. The production work factor is
 * asserted separately below, so lowering the default cannot slip through as a
 * silent "optimisation".
 */
const TEST_ITERATIONS = 1_000;

function createMemoryStorage(): {
  repository: PrivateAreaLockRepository;
  read: () => PrivateAreaLockEnvelope | null;
} {
  let value: PrivateAreaLockEnvelope | null = null;
  return {
    repository: {
      load: () => value,
      save: (envelope) => {
        value = envelope;
        return true;
      },
      clear: () => {
        value = null;
      },
      isPersistent: () => true,
    },
    read: () => value,
  };
}

/** A browser that refuses every write, the way private browsing can. */
function createBlockedRepository(): PrivateAreaLockRepository {
  return {
    load: () => null,
    save: () => false,
    clear: () => undefined,
    isPersistent: () => false,
  };
}

describe('private-area crypto primitives', () => {
  it('derives the same key twice from the same code and salt, and a different key otherwise', async () => {
    const salt = createSalt();
    const first = await deriveKeyFromPin('4821', salt, TEST_ITERATIONS);
    const second = await deriveKeyFromPin('4821', salt, TEST_ITERATIONS);
    const wrong = await deriveKeyFromPin('4822', salt, TEST_ITERATIONS);

    const sealed = await encryptString(first, 'sealed text', null);

    await expect(decryptString(second, sealed)).resolves.toBe('sealed text');
    await expect(decryptString(wrong, sealed)).rejects.toThrow();
  });

  it('gives every payload its own nonce', async () => {
    const key = await deriveKeyFromPin('4821', createSalt(), TEST_ITERATIONS);

    const one = await encryptString(key, 'same text', null);
    const two = await encryptString(key, 'same text', null);

    expect(one.iv).not.toBe(two.iv);
    expect(one.ciphertext).not.toBe(two.ciphertext);
  });

  it('refuses a payload that was changed after it was sealed', async () => {
    const key = await deriveKeyFromPin('4821', createSalt(), TEST_ITERATIONS);
    const sealed = await encryptString(key, VERIFIER_PLAINTEXT, 'label');

    const tamperedCiphertext = fromBase64(sealed.ciphertext);
    tamperedCiphertext[0] = (tamperedCiphertext[0] ?? 0) ^ 0xff;

    await expect(
      decryptString(key, { ...sealed, ciphertext: toBase64(tamperedCiphertext) }),
    ).rejects.toThrow();
    await expect(
      decryptString(key, { ...sealed, iv: toBase64(new Uint8Array(12)) }),
    ).rejects.toThrow();
    // The label is authenticated too, so a payload cannot be moved elsewhere.
    await expect(decryptString(key, { ...sealed, aad: 'somewhere else' })).rejects.toThrow();
  });
});

describe('createPrivateAreaLock', () => {
  it('keeps the published work factor rather than the test one', () => {
    // Guards the seam that `TEST_ITERATIONS` opens: production must never be
    // quietly weakened to make a test or a page load faster.
    expect(PBKDF2_ITERATIONS).toBeGreaterThanOrEqual(210_000);
    expect(TEST_ITERATIONS).toBeLessThan(PBKDF2_ITERATIONS);
  });

  it('reports nothing enrolled until a code is created', async () => {
    const { repository } = createMemoryStorage();
    const lock = createPrivateAreaLock(repository, { iterations: TEST_ITERATIONS });

    expect(lock.isEnrolled()).toBe(false);
    await expect(lock.unlock('482193')).resolves.toBe('not-enrolled');
  });

  it('requires 6 to 12 digits for new enrollment and PIN changes', async () => {
    const { repository } = createMemoryStorage();
    const lock = createPrivateAreaLock(repository, { iterations: TEST_ITERATIONS });

    await expect(lock.enroll('4821')).resolves.toBe('unavailable');
    await expect(lock.enroll('48219')).resolves.toBe('unavailable');
    await expect(lock.enroll('1234567890123')).resolves.toBe('unavailable');
    expect(lock.isEnrolled()).toBe(false);

    await expect(lock.enroll('482193')).resolves.toBe('enrolled');
    await expect(lock.changePin('482193', '7654')).resolves.toBe('unavailable');
    await expect(lock.changePin('482193', '76543')).resolves.toBe('unavailable');
    await expect(lock.changePin('482193', '1234567890123')).resolves.toBe('unavailable');
    await expect(lock.unlock('482193')).resolves.toBe('unlocked');
  });

  it('accepts only the code that was created', async () => {
    const { repository } = createMemoryStorage();
    const lock = createPrivateAreaLock(repository, { iterations: TEST_ITERATIONS });

    await expect(lock.enroll('482193')).resolves.toBe('enrolled');
    expect(lock.isEnrolled()).toBe(true);

    await expect(lock.unlock('482193')).resolves.toBe('unlocked');
    await expect(lock.unlock('482293')).resolves.toBe('rejected');
    await expect(lock.unlock('123456')).resolves.toBe('rejected');
    await expect(lock.unlock('4821931')).resolves.toBe('rejected');
  });

  it('accepts a code of any accepted new length up to 12 digits', async () => {
    const { repository } = createMemoryStorage();
    const lock = createPrivateAreaLock(repository, { iterations: TEST_ITERATIONS });

    await expect(lock.enroll('123456789012')).resolves.toBe('enrolled');
    await expect(lock.unlock('123456789012')).resolves.toBe('unlocked');
  });

  it('stores no trace of the code and no record of when it was used', async () => {
    const { repository, read } = createMemoryStorage();
    const lock = createPrivateAreaLock(repository, { iterations: TEST_ITERATIONS });

    await lock.enroll('482193');
    const before = read();

    expect(before).not.toBeNull();
    const stored = JSON.stringify(before);
    expect(stored).not.toContain('482193');
    expect(stored).not.toContain(VERIFIER_PLAINTEXT);
    expect(before?.metadata.kdf).toBe('PBKDF2-SHA256');
    expect(before?.metadata.cipher).toBe('AES-GCM');
    expect(before?.metadata.keyLength).toBe(256);
    expect(before?.metadata.nonceLength).toBe(96);
    expect(before?.metadata.iterations).toBe(TEST_ITERATIONS);
    expect(before?.metadata.salt).not.toBe('');

    await lock.unlock('482193');

    // A timestamp of the last time the area was opened is exactly the kind of
    // evidence somebody else reading the device would find useful, so it stays
    // empty on purpose.
    expect(read()?.metadata.lastUnlockedAt).toBeNull();
  });

  it('refuses to replace a code that already exists', async () => {
    const { repository } = createMemoryStorage();
    const lock = createPrivateAreaLock(repository, { iterations: TEST_ITERATIONS });

    await lock.enroll('482193');
    await expect(lock.enroll('765432')).resolves.toBe('rejected');
    await expect(lock.unlock('482193')).resolves.toBe('unlocked');
    await expect(lock.unlock('765432')).resolves.toBe('rejected');
  });

  it('changes the code, retires the old one and rotates the salt', async () => {
    const { repository, read } = createMemoryStorage();
    const lock = createPrivateAreaLock(repository, { iterations: TEST_ITERATIONS });

    await lock.enroll('482193');
    const originalSalt = read()?.metadata.salt;

    await expect(lock.changePin('482193', '7654321')).resolves.toBe('changed');
    expect(read()?.metadata.salt).not.toBe(originalSalt);

    await expect(lock.unlock('7654321')).resolves.toBe('unlocked');
    await expect(lock.unlock('482193')).resolves.toBe('rejected');
  });

  it('refuses a change authorised with the wrong code', async () => {
    const { repository } = createMemoryStorage();
    const lock = createPrivateAreaLock(repository, { iterations: TEST_ITERATIONS });

    await lock.enroll('482193');
    await expect(lock.changePin('111111', '765432')).resolves.toBe('rejected');
    await expect(lock.unlock('482193')).resolves.toBe('unlocked');
    await expect(lock.unlock('765432')).resolves.toBe('rejected');
  });

  it('reports unavailable when the device refuses storage', async () => {
    const lock = createPrivateAreaLock(createBlockedRepository(), { iterations: TEST_ITERATIONS });

    await expect(lock.enroll('482193')).resolves.toBe('unavailable');
    expect(lock.isEnrolled()).toBe(false);
    await expect(lock.unlock('482193')).resolves.toBe('not-enrolled');
  });

  it('removes the code on request', async () => {
    const { repository } = createMemoryStorage();
    const lock = createPrivateAreaLock(repository, { iterations: TEST_ITERATIONS });

    await lock.enroll('482193');
    lock.forget();

    expect(lock.isEnrolled()).toBe(false);
    await expect(lock.unlock('482193')).resolves.toBe('not-enrolled');
  });

  it('keeps legacy 4-digit envelopes unlockable and upgradeable without losing encrypted data', async () => {
    const { repository } = createMemoryStorage();
    const salt = createSalt();
    const legacyVaultKey = await createVaultKey();
    const legacyKek = await deriveKeyFromPin('4821', salt, TEST_ITERATIONS);
    const sealedData = await encryptString(legacyVaultKey, 'existing survivor record', null);

    // Seed a legacy 4-digit envelope written before the 6-digit new-PIN rule.
    repository.save({
      schemaVersion: SCHEMA_VERSION,
      metadata: {
        schemaVersion: SCHEMA_VERSION,
        kdf: 'PBKDF2-SHA256',
        iterations: TEST_ITERATIONS,
        salt,
        keyLength: 256,
        cipher: 'AES-GCM',
        nonceLength: 96,
        createdAt: '2026-01-01T00:00:00.000Z',
        lastUnlockedAt: null,
      },
      verifier: await encryptString(
        legacyKek,
        VERIFIER_PLAINTEXT,
        'zimcalculator.private-area.verifier',
      ),
      wrappedVaultKey: await wrapVaultKey(legacyKek, legacyVaultKey),
    });

    const lock = createPrivateAreaLock(repository, { iterations: TEST_ITERATIONS });
    await expect(lock.unlock('4821')).resolves.toBe('unlocked');
    await expect(decryptString(lock.getVaultKey()!, sealedData)).resolves.toBe(
      'existing survivor record',
    );

    // Upgrading from a legacy 4-digit PIN to a 6-digit PIN keeps the same vault key.
    await expect(lock.changePin('4821', '765432')).resolves.toBe('changed');
    lock.endSession();
    await expect(lock.unlock('765432')).resolves.toBe('unlocked');
    await expect(decryptString(lock.getVaultKey()!, sealedData)).resolves.toBe(
      'existing survivor record',
    );
    await expect(lock.unlock('4821')).resolves.toBe('rejected');
  });

  it('applies progressive in-memory backoff after consecutive wrong attempts without writing to storage', async () => {
    const repository = createLocalStorageLockRepository();
    let clock = 10_000;
    const lock = createPrivateAreaLock(repository, {
      iterations: TEST_ITERATIONS,
      now: () => clock,
      backoffScheduleMs: FAILED_UNLOCK_BACKOFF_MS,
    });

    await expect(lock.enroll('482193')).resolves.toBe('enrolled');
    const storageBefore = window.localStorage.getItem(PRIVATE_AREA_LOCK_STORAGE_KEY);
    const keyCountBefore = window.localStorage.length;

    // First two wrong guesses carry 0ms cooldown; third triggers 1,000ms cooldown.
    await expect(lock.unlock('111111')).resolves.toBe('rejected');
    await expect(lock.unlock('222222')).resolves.toBe('rejected');
    await expect(lock.unlock('333333')).resolves.toBe('rejected');

    // During the 1,000ms cooldown, even the real PIN is rejected silently.
    clock += 500;
    await expect(lock.unlock('482193')).resolves.toBe('rejected');

    // Once the cooldown elapses, a 4th wrong guess triggers the 2,000ms cooldown.
    clock += 500;
    await expect(lock.unlock('444444')).resolves.toBe('rejected');
    clock += 1_500;
    await expect(lock.unlock('482193')).resolves.toBe('rejected');

    // After 2,000ms total, the real PIN unlocks and resets the backoff counter.
    clock += 500;
    await expect(lock.unlock('482193')).resolves.toBe('unlocked');

    // No failed-attempt counter or timestamp was ever persisted to storage.
    expect(window.localStorage.length).toBe(keyCountBefore);
    expect(window.localStorage.getItem(PRIVATE_AREA_LOCK_STORAGE_KEY)).toBe(storageBefore);
  });
});

describe('local storage lock repository', () => {
  it('round-trips a real envelope and validates what it reads back', async () => {
    const repository = createLocalStorageLockRepository();
    expect(repository.isPersistent()).toBe(true);

    const lock = createPrivateAreaLock(repository, { iterations: TEST_ITERATIONS });
    await expect(lock.enroll('482193')).resolves.toBe('enrolled');

    const raw = window.localStorage.getItem(PRIVATE_AREA_LOCK_STORAGE_KEY);
    expect(raw).not.toBeNull();
    expect(isPrivateAreaLockEnvelope(JSON.parse(raw ?? 'null'))).toBe(true);

    // A second repository instance stands in for the next page load.
    const reopened = createLocalStorageLockRepository();
    expect(reopened.load()).not.toBeNull();
    await expect(
      createPrivateAreaLock(reopened, { iterations: TEST_ITERATIONS }).unlock('482193'),
    ).resolves.toBe('unlocked');
  });

  it('treats a damaged envelope as no lock at all, so the area stays closed', () => {
    window.localStorage.setItem(
      PRIVATE_AREA_LOCK_STORAGE_KEY,
      JSON.stringify({ schemaVersion: 1, metadata: { kdf: 'PBKDF2-SHA256' } }),
    );

    expect(createLocalStorageLockRepository().load()).toBeNull();
    expect(isPrivateAreaLockEnvelope(null)).toBe(false);
    expect(isPrivateAreaLockEnvelope({ schemaVersion: 1 })).toBe(false);
  });

  it('clears the envelope it wrote', async () => {
    const repository = createLocalStorageLockRepository();
    await createPrivateAreaLock(repository, { iterations: TEST_ITERATIONS }).enroll('482193');

    repository.clear();

    expect(window.localStorage.getItem(PRIVATE_AREA_LOCK_STORAGE_KEY)).toBeNull();
    expect(repository.load()).toBeNull();
  });
});

describe('private-area vault key lifecycle', () => {
  it('persists the vault key only in a wrapped form after enrolment', async () => {
    const { repository, read } = createMemoryStorage();
    const lock = createPrivateAreaLock(repository, { iterations: TEST_ITERATIONS });

    await expect(lock.enroll('482193')).resolves.toBe('enrolled');

    const envelope = read();
    expect(envelope?.wrappedVaultKey).not.toBeNull();
    expect(envelope?.wrappedVaultKey?.ciphertext).not.toBe('');
    expect(lock.getVaultKey()).not.toBeNull();
  });

  it('exposes the session key after enrol and unlock, and clears it when the session ends', async () => {
    const { repository } = createMemoryStorage();
    const lock = createPrivateAreaLock(repository, { iterations: TEST_ITERATIONS });

    await lock.enroll('482193');
    expect(lock.getVaultKey()).not.toBeNull();

    lock.endSession();
    expect(lock.getVaultKey()).toBeNull();

    await expect(lock.unlock('482193')).resolves.toBe('unlocked');
    expect(lock.getVaultKey()).not.toBeNull();
  });

  it('leaves no session key after a rejected attempt', async () => {
    const { repository } = createMemoryStorage();
    const lock = createPrivateAreaLock(repository, { iterations: TEST_ITERATIONS });

    await lock.enroll('482193');
    lock.endSession();

    await expect(lock.unlock('999999')).resolves.toBe('rejected');
    expect(lock.getVaultKey()).toBeNull();
  });

  it('drops the key on forget', async () => {
    const { repository } = createMemoryStorage();
    const lock = createPrivateAreaLock(repository, { iterations: TEST_ITERATIONS });

    await lock.enroll('482193');
    expect(lock.getVaultKey()).not.toBeNull();

    lock.forget();
    expect(lock.getVaultKey()).toBeNull();
  });

  it('keeps the same vault key across a code change, so sealed content stays readable', async () => {
    const { repository } = createMemoryStorage();
    const lock = createPrivateAreaLock(repository, { iterations: TEST_ITERATIONS });

    await lock.enroll('482193');
    const key = lock.getVaultKey();
    expect(key).not.toBeNull();

    // Seal content under the vault key before the code changes.
    const sealed = await encryptString(key!, 'before the change', null);

    await expect(lock.changePin('482193', '765432')).resolves.toBe('changed');
    // The session key is the same vault key, so the old content still opens.
    await expect(decryptString(lock.getVaultKey()!, sealed)).resolves.toBe('before the change');

    // After a fresh unlock with the new code, the same content still opens:
    // the vault key was re-wrapped, not rotated.
    lock.endSession();
    await expect(lock.unlock('765432')).resolves.toBe('unlocked');
    await expect(decryptString(lock.getVaultKey()!, sealed)).resolves.toBe('before the change');

    // The old code no longer authenticates.
    lock.endSession();
    await expect(lock.unlock('482193')).resolves.toBe('rejected');
  });

  it('adopts and rewrites a legacy envelope without a wrapped vault key on unlock', async () => {
    const { repository, read } = createMemoryStorage();
    const lock = createPrivateAreaLock(repository, { iterations: TEST_ITERATIONS });

    await lock.enroll('482193');
    // Simulate an envelope written before the vault key existed.
    const legacy = { ...read()!, wrappedVaultKey: null };
    repository.save(legacy);

    lock.endSession();
    expect(lock.getVaultKey()).toBeNull();

    await expect(lock.unlock('482193')).resolves.toBe('unlocked');
    // The envelope now carries a wrapped key for the next session.
    expect(read()?.wrappedVaultKey).not.toBeNull();
    expect(lock.getVaultKey()).not.toBeNull();
    expect(lock.getVaultKey()?.extractable).toBe(false);
  });

  it('seals the active session key as non-extractable on enrol, unlock, changePin and legacy adoption', async () => {
    const { repository } = createMemoryStorage();
    const lock = createPrivateAreaLock(repository, { iterations: TEST_ITERATIONS });

    await expect(lock.enroll('482193')).resolves.toBe('enrolled');
    const enrolledKey = lock.getVaultKey();
    expect(enrolledKey).not.toBeNull();
    expect(enrolledKey?.extractable).toBe(false);
    await expect(crypto.subtle.exportKey('raw', enrolledKey!)).rejects.toThrow();

    lock.endSession();
    await expect(lock.unlock('482193')).resolves.toBe('unlocked');
    const unlockedKey = lock.getVaultKey();
    expect(unlockedKey?.extractable).toBe(false);
    await expect(crypto.subtle.exportKey('raw', unlockedKey!)).rejects.toThrow();

    await expect(lock.changePin('482193', '765432')).resolves.toBe('changed');
    const rotatedKey = lock.getVaultKey();
    expect(rotatedKey?.extractable).toBe(false);
    await expect(crypto.subtle.exportKey('raw', rotatedKey!)).rejects.toThrow();
  });
});