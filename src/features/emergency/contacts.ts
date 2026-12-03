/**
 * The people a user would contact in an emergency.
 *
 * Names and numbers are sealed like any other vault content, so the contact
 * list is unreadable while the area is closed — including to somebody holding
 * the unlocked phone who does not know the code.
 */

import type { VaultStore } from '@/features/privateArea';
import { createId, nowIso } from '@/lib/utils';
import { SCHEMA_VERSION, type TrustedContact } from '@/types';
import { isTrustedContact } from './guards';
import {
  TRUSTED_CONTACT_KIND,
  isTrustedContactInput,
  normaliseNumber,
  type TrustedContactInput,
} from './types';

/**
 * Finds an existing contact whose normalised phone number matches `phoneNumber`,
 * ignoring the contact currently being edited (`excludeId`).
 */
export function findDuplicateContact(
  contacts: readonly TrustedContact[],
  phoneNumber: string,
  excludeId?: string,
): TrustedContact | null {
  const target = normaliseNumber(phoneNumber);
  if (target.length === 0) {
    return null;
  }
  return (
    contacts.find(
      (contact) => contact.id !== excludeId && normaliseNumber(contact.phoneNumber) === target,
    ) ?? null
  );
}

export interface ContactBook {
  /** Primary contact first, then alphabetical. */
  list(): Promise<readonly TrustedContact[]>;
  /** Creates or replaces a contact. `null` when invalid, duplicate, or refused. */
  save(input: TrustedContactInput, id?: string): Promise<TrustedContact | null>;
  remove(id: string): Promise<boolean>;
}

export function createContactBook(vault: VaultStore): ContactBook {
  async function list(): Promise<readonly TrustedContact[]> {
    const records = await vault.list<unknown>(TRUSTED_CONTACT_KIND);
    return records.filter(isTrustedContact).sort((left, right) => {
      if (left.isPrimary !== right.isPrimary) {
        return left.isPrimary ? -1 : 1;
      }
      // Sorted here rather than in the store: SQL-style ordering has no place
      // in a list that has to read the same way on every device.
      return left.displayName.localeCompare(right.displayName);
    });
  }

  async function demoteOthers(keepId: string): Promise<void> {
    for (const other of await list()) {
      if (other.id !== keepId && other.isPrimary) {
        await vault.put(
          TRUSTED_CONTACT_KIND,
          { ...other, isPrimary: false, updatedAt: nowIso() },
          other.id,
        );
      }
    }
  }

  return {
    list,

    async save(input: TrustedContactInput, id?: string): Promise<TrustedContact | null> {
      if (!isTrustedContactInput(input)) {
        return null;
      }

      const current = await list();
      const existing = id === undefined ? null : (current.find((one) => one.id === id) ?? null);
      const contactId = existing?.id ?? id ?? createId();

      // Prevent duplicate entries for the same phone number.
      if (findDuplicateContact(current, input.phoneNumber, contactId) !== null) {
        return null;
      }

      const now = nowIso();

      // Only one contact can be the first one to call.
      if (input.isPrimary) {
        await demoteOthers(contactId);
      }

      const contact: TrustedContact = {
        id: contactId,
        schemaVersion: SCHEMA_VERSION,
        displayName: input.displayName.trim(),
        phoneNumber: input.phoneNumber.trim(),
        relationship: input.relationship.trim(),
        isPrimary: input.isPrimary,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };

      const written = await vault.put(TRUSTED_CONTACT_KIND, contact, contactId);
      if (written === null) {
        return null;
      }
      // Return exactly the record that was sealed, so a caller sees what
      // `list()` will read back rather than a second, differently-timed copy.
      return contact;
    },

    async remove(id: string): Promise<boolean> {
      return vault.remove(TRUSTED_CONTACT_KIND, id);
    },
  };
}
