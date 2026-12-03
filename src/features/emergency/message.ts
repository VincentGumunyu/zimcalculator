/**
 * The text that leaves the phone, and the links that carry it.
 *
 * Kept as pure functions because every character here is read by somebody who
 * is trying to act quickly: the message states what is needed, and the location
 * is written as plain coordinates. No map service is contacted by this
 * application, so no third party learns where the user is.
 */

import { normaliseNumber } from './types';

export const ALERT_MESSAGE_LEAD = 'I need help. Please call me now.';

export function buildAlertMessage(locationText: string | null): string {
  return locationText === null
    ? ALERT_MESSAGE_LEAD
    : `${ALERT_MESSAGE_LEAD}\nMy location: ${locationText}`;
}

/**
 * A link that opens the phone's messaging app with the message already typed.
 *
 * `?body=` is accepted by both Android and iOS. Whether the message is actually
 * sent, and whether it sends when there is no signal, is decided by that app and
 * the network — never by us, which is why the screen never claims a delivery.
 */
export function buildSmsLink(number: string, body: string): string {
  return `sms:${normaliseNumber(number)}?body=${encodeURIComponent(body)}`;
}

/**
 * Opens the messaging app without choosing a recipient.
 *
 * The user picks who receives the message in their own app. That is deliberate:
 * an emergency message must not be addressed to a number the application
 * guessed, and the contact list may be empty until the user creates one.
 */
export function buildSmsComposerLink(body: string): string {
  return `sms:?body=${encodeURIComponent(body)}`;
}

/** `wa.me` takes digits only, so a leading `+` is dropped. */
export function buildWhatsAppLink(number: string, body: string): string {
  const digits = normaliseNumber(number).replace(/^\+/, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(body)}`;
}

export function buildTelLink(number: string): string {
  return `tel:${normaliseNumber(number)}`;
}
