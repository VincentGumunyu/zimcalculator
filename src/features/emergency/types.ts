/**
 * Emergency alerting - constants and input rules.
 *
 * Nothing here knows about React or about storage: the message that a contact
 * receives, and whether a number can be dialled at all, are decided by pure
 * functions so both can be tested directly.
 */

import { isNonEmptyString } from '@/lib/validation/guards';

/** Vault record kinds owned by this feature. */
export const TRUSTED_CONTACT_KIND = 'trusted-contact';
export const EMERGENCY_ALERT_KIND = 'emergency-alert';

export const CONTACT_NAME_MAX_LENGTH = 60;
export const CONTACT_RELATIONSHIP_MAX_LENGTH = 40;
export const CONTACT_NUMBER_MAX_LENGTH = 20;

/** What the user types when adding somebody they trust. */
export interface TrustedContactInput {
  readonly displayName: string;
  readonly phoneNumber: string;
  readonly relationship: string;
  readonly isPrimary: boolean;
}

/**
 * Characters people actually use when writing a number down.
 *
 * The value is deliberately not validated against a country's numbering plan.
 * Rejecting a number the user knows to be correct — because it is a short code,
 * a neighbour's landline, or written with brackets — would be worse than
 * accepting an odd-looking one, and it is the user who has to reach that number
 * in a crisis, not the application.
 */
const NUMBER_CHARACTERS = /^[+()\d\s-]+$/;

/**
 * Eleven digits is the longest national number in practice; fifteen is the
 * E.164 maximum. Below seven digits nothing is dialable on a mobile network.
 */
const MIN_NUMBER_DIGITS = 7;
const MAX_NUMBER_DIGITS = 15;

export function isDialableNumber(value: string): boolean {
  if (
    !isNonEmptyString(value) ||
    value.length > CONTACT_NUMBER_MAX_LENGTH ||
    !NUMBER_CHARACTERS.test(value)
  ) {
    return false;
  }
  const digits = value.replace(/\D+/g, '');
  return digits.length >= MIN_NUMBER_DIGITS && digits.length <= MAX_NUMBER_DIGITS;
}

/**
 * The digits-only form that `tel:`, `sms:` and `wa.me` expect.
 *
 * A leading `+` is preserved, because that is what makes a number
 * international; everything else a person might type is dropped.
 */
export function normaliseNumber(value: string): string {
  const digits = value.replace(/\D+/g, '');
  return value.trimStart().startsWith('+') ? `+${digits}` : digits;
}

export function isTrustedContactInput(value: TrustedContactInput): boolean {
  return (
    isNonEmptyString(value.displayName.trim()) &&
    value.displayName.length <= CONTACT_NAME_MAX_LENGTH &&
    isDialableNumber(value.phoneNumber) &&
    value.relationship.length <= CONTACT_RELATIONSHIP_MAX_LENGTH
  );
}
