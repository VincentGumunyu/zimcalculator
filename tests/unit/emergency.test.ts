import { describe, expect, it } from 'vitest';
import {
  ALERT_MESSAGE_LEAD,
  DELIVERY_METHOD,
  EMERGENCY_ALERT_KIND,
  TRUSTED_CONTACT_KIND,
  buildAlertMessage,
  buildSmsComposerLink,
  buildSmsLink,
  buildTelLink,
  buildWhatsAppLink,
  createAlert,
  createAlertLog,
  createContactBook,
  describeAlertStatus,
  describeDeliveryMethod,
  findDuplicateContact,
  isDialableNumber,
  normaliseNumber,
  transition,
} from '@/features/emergency';
import { DEMO_MODE_ENABLED } from '@/features/emergency/demo';
import { VAULT_STORAGE_KEY, createVaultKey, createVaultStore } from '@/features/privateArea';
import type { KeyValueStorage } from '@/lib/db/safeStorage';

/**
 * Emergency alerting - pure rules and vault-backed records.
 *
 * Every number here is synthetic. No real person, number or position is used.
 */

function createMemoryStorage(initial: Record<string, string> = {}): KeyValueStorage & {
  readonly entries: Map<string, string>;
} {
  const entries = new Map(Object.entries(initial));
  return {
    entries,
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => {
      entries.set(key, value);
    },
    removeItem: (key) => {
      entries.delete(key);
    },
  };
}

const rejectingStorage: KeyValueStorage = {
  getItem: () => null,
  setItem: () => {
    throw new Error('QuotaExceededError');
  },
  removeItem: () => {
    throw new Error('SecurityError');
  },
};

describe('isDialableNumber', () => {
  it('accepts numbers people actually write down', () => {
    for (const value of ['0771234567', '+263771234567', '(077) 123-4567', '0771 234 567']) {
      expect(isDialableNumber(value)).toBe(true);
    }
  });

  it('rejects what no network could dial, without pretending to know numbering plans', () => {
    for (const value of ['', '   ', '123456', '0771234567890123', '07a7123456', '07712345678901234567']) {
      expect(isDialableNumber(value)).toBe(false);
    }
    // A short code is odd-looking but a person may genuinely need it.
    expect(isDialableNumber('12345')).toBe(false);
  });
});

describe('normaliseNumber', () => {
  it('reduces a written number to the form tel:, sms: and wa.me expect', () => {
    expect(normaliseNumber('(077) 123-4567')).toBe('0771234567');
    expect(normaliseNumber('0771 234 567')).toBe('0771234567');
    expect(normaliseNumber('+263 77 123 4567')).toBe('+263771234567');
  });

  it('keeps a leading plus, because that is what makes a number international', () => {
    expect(normaliseNumber('  +263 77 123 4567')).toBe('+263771234567');
  });
});

describe('alert message and links', () => {
  it('states the request for help and adds the position only when there is one', () => {
    expect(buildAlertMessage(null)).toBe(ALERT_MESSAGE_LEAD);
    expect(buildAlertMessage('-17.82922, 31.05396')).toBe(
      `${ALERT_MESSAGE_LEAD}\nMy location: -17.82922, 31.05396`,
    );
  });

  it('builds links that open the phone app with the message already typed', () => {
    const body = buildAlertMessage('-17.82922, 31.05396');

    expect(buildSmsLink('+263 77 123 4567', body)).toBe(
      `sms:+263771234567?body=${encodeURIComponent(body)}`,
    );
    // No recipient is guessed: the user chooses one in their own app.
    expect(buildSmsComposerLink(body)).toBe(`sms:?body=${encodeURIComponent(body)}`);
    expect(buildTelLink('(077) 123-4567')).toBe('tel:0771234567');
    // `wa.me` takes digits only, so the international prefix's plus is dropped.
    expect(buildWhatsAppLink('+263 77 123 4567', body)).toBe(
      `https://wa.me/263771234567?text=${encodeURIComponent(body)}`,
    );
  });
});

describe('production demo recipient removal', () => {
  it('disables demonstration mode in production builds', () => {
    expect(DEMO_MODE_ENABLED).toBe(false);
  });
});

describe('alert lifecycle', () => {
  it('starts idle and appends every transition, never rewriting history', () => {
    const alert = createAlert(DELIVERY_METHOD);
    expect(alert.status).toBe('IDLE');
    expect(alert.deliveryMethod).toBe('manual');
    expect(alert.events).toHaveLength(1);

    const queued = transition(alert, 'QUEUED', 'Message prepared.');
    const failed = transition(queued, 'FAILED', 'Nothing was transmitted.', {
      failureReason: 'No messaging app was found.',
    });

    expect(failed.status).toBe('FAILED');
    expect(failed.failureReason).toBe('No messaging app was found.');
    expect(failed.events.map((event) => event.status)).toEqual(['IDLE', 'QUEUED', 'FAILED']);

    // The earlier states are untouched: events are appended, not mutated.
    expect(alert.events).toHaveLength(1);
    expect(queued.events).toHaveLength(2);
  });
});

describe('describing an alert honestly', () => {
  it('never calls a prepared message sent', () => {
    const queued = transition(createAlert('manual'), 'QUEUED', 'Message prepared.');
    expect(describeAlertStatus(queued)).toContain('has not been sent');

    // Opening the messaging app is not proof of delivery, so the wording says
    // both what happened and what the app cannot know.
    const sending = transition(createAlert('manual'), 'SENDING', 'Messaging app opened.');
    expect(describeAlertStatus(sending)).toContain('cannot confirm');
    expect(describeAlertStatus(sending)).not.toContain('Delivery confirmed');
  });

  it('reports a confirmed delivery and a failure reason in plain language', () => {
    const confirmed = transition(createAlert('manual'), 'SENT', 'Confirmed.', {
      deliveryConfirmedAt: '2026-01-02T03:04:05.000Z',
    });
    expect(describeAlertStatus(confirmed)).toContain('Delivery confirmed');

    const failed = transition(createAlert('manual'), 'FAILED', 'Failed.', {
      failureReason: 'No messaging app was found.',
    });
    expect(describeAlertStatus(failed)).toBe('No messaging app was found.');

    const cancelled = transition(createAlert('manual'), 'CANCELLED', 'Cancelled.');
    expect(describeAlertStatus(cancelled)).toContain('Nothing was sent');

    expect(describeAlertStatus(null)).toBe('No alert has been prepared on this device yet.');
  });

  it('says exactly what the shipped provider does and does not do', () => {
    expect(DELIVERY_METHOD).toBe('manual');
    expect(describeDeliveryMethod('manual')).toContain('Nothing is sent for you');
    expect(describeDeliveryMethod('gateway')).toContain('not available in this build');
  });
});

describe('contact book', () => {
  async function createBook() {
    const storage = createMemoryStorage();
    const vault = createVaultStore(await createVaultKey(), storage);
    return { book: createContactBook(vault), storage, vault };
  }

  it('seals a contact and reads it back', async () => {
    const { book, storage } = await createBook();

    const saved = await book.save({
      displayName: '  Mama  ',
      phoneNumber: '077 123 4567',
      relationship: 'Mother',
      isPrimary: true,
    });

    expect(saved).not.toBeNull();
    expect(saved?.displayName).toBe('Mama');

    const listed = await book.list();
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({
      id: saved?.id,
      displayName: 'Mama',
      phoneNumber: '077 123 4567',
      relationship: 'Mother',
      isPrimary: true,
    });

    // The number never appears in the clear in storage.
    expect(storage.getItem(VAULT_STORAGE_KEY)).not.toContain('077 123 4567');
  });

  it('refuses input it could not dial, and saves nothing', async () => {
    const { book } = await createBook();

    await expect(
      book.save({ displayName: '', phoneNumber: '0771234567', relationship: '', isPrimary: false }),
    ).resolves.toBeNull();
    await expect(
      book.save({ displayName: 'Bob', phoneNumber: '12345', relationship: '', isPrimary: false }),
    ).resolves.toBeNull();

    await expect(book.list()).resolves.toEqual([]);
  });

  it('keeps exactly one primary contact, ordered first and then alphabetically', async () => {
    const { book } = await createBook();

    const first = await book.save({
      displayName: 'Zodwa',
      phoneNumber: '0771234567',
      relationship: '',
      isPrimary: true,
    });
    const second = await book.save({
      displayName: 'Anna',
      phoneNumber: '0779876543',
      relationship: '',
      isPrimary: true,
    });
    await book.save({
      displayName: 'Brian',
      phoneNumber: '0775551234',
      relationship: '',
      isPrimary: false,
    });

    const listed = await book.list();
    expect(listed.map((contact) => contact.displayName)).toEqual(['Anna', 'Brian', 'Zodwa']);
    expect(listed.filter((contact) => contact.isPrimary)).toHaveLength(1);
    expect(listed.find((contact) => contact.isPrimary)?.id).toBe(second?.id);
    // The earlier primary was demoted in place, not duplicated.
    expect(listed.find((contact) => contact.id === first?.id)?.isPrimary).toBe(false);
  });

  it('drops a record that is not a contact instead of showing it', async () => {
    const { book, vault } = await createBook();
    await vault.put(TRUSTED_CONTACT_KIND, { id: 'forged', displayName: 42 });

    await expect(book.list()).resolves.toEqual([]);
  });

  it('removes a contact', async () => {
    const { book } = await createBook();
    const saved = await book.save({
      displayName: 'Mama',
      phoneNumber: '0771234567',
      relationship: '',
      isPrimary: false,
    });

    await expect(book.remove(saved!.id)).resolves.toBe(true);
    await expect(book.list()).resolves.toEqual([]);
  });

  it('rejects duplicate phone numbers across formatting differences while allowing edits to the same contact', async () => {
    const { book } = await createBook();

    const first = await book.save({
      displayName: 'Tete',
      phoneNumber: '+263 77 123 4567',
      relationship: 'Aunt',
      isPrimary: false,
    });
    expect(first).not.toBeNull();

    // Same normalised digits with different spacing/punctuation must be rejected.
    await expect(
      book.save({
        displayName: 'Other Name',
        phoneNumber: '+263-77-123-4567',
        relationship: 'Friend',
        isPrimary: false,
      }),
    ).resolves.toBeNull();

    const listed = await book.list();
    expect(findDuplicateContact(listed, '+263771234567')?.id).toBe(first?.id);
    expect(findDuplicateContact(listed, '+263771234567', first?.id)).toBeNull();

    // Updating the existing contact with the same number succeeds cleanly.
    const updated = await book.save(
      {
        displayName: 'Tete Mary',
        phoneNumber: '+263 77 123 4567',
        relationship: 'Aunt',
        isPrimary: true,
      },
      first!.id,
    );
    expect(updated?.displayName).toBe('Tete Mary');
    expect(updated?.isPrimary).toBe(true);
    expect(await book.list()).toHaveLength(1);
  });

  it('supports international numbers from different country codes without forcing one prefix', async () => {
    const { book } = await createBook();

    const uk = await book.save({
      displayName: 'Cousin UK',
      phoneNumber: '+44 7700 900123',
      relationship: 'Cousin',
      isPrimary: false,
    });
    const za = await book.save({
      displayName: 'Sister SA',
      phoneNumber: '+27 82 555 0199',
      relationship: 'Sister',
      isPrimary: false,
    });

    expect(uk?.phoneNumber).toBe('+44 7700 900123');
    expect(za?.phoneNumber).toBe('+27 82 555 0199');
    expect(await book.list()).toHaveLength(2);
  });
});

describe('alert log', () => {
  it('reports the newest alert by creation time', async () => {
    const vault = createVaultStore(await createVaultKey(), createMemoryStorage());
    const log = createAlertLog(vault);

    const older = { ...createAlert('manual'), id: 'older', createdAt: '2026-01-01T00:00:00.000Z' };
    const newer = { ...createAlert('manual'), id: 'newer', createdAt: '2026-02-01T00:00:00.000Z' };

    await expect(log.save(older)).resolves.toBe(true);
    await expect(log.save(newer)).resolves.toBe(true);
    await expect(log.latest()).resolves.toMatchObject({ id: 'newer' });
  });

  it('drops an alert that does not validate rather than showing a wrong one', async () => {
    const vault = createVaultStore(await createVaultKey(), createMemoryStorage());
    const log = createAlertLog(vault);

    await vault.put(EMERGENCY_ALERT_KIND, { id: 'forged', status: 'SENT' });
    await expect(log.latest()).resolves.toBeNull();

    await log.save(createAlert('manual'));
    await expect(log.latest()).resolves.toMatchObject({ status: 'IDLE' });
  });

  it('reports a write the device refused', async () => {
    const log = createAlertLog(createVaultStore(await createVaultKey(), rejectingStorage));
    await expect(log.save(createAlert('manual'))).resolves.toBe(false);
  });
});
