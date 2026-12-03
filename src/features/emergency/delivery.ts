import type { EmergencyAlert, EmergencyDeliveryMethod } from '@/types';

/**
 * How an alert leaves the phone.
 *
 * This build ships the `manual` provider only, and there is deliberately no
 * switch for the other one. `gateway` needs a server endpoint and a contracted
 * SMS provider (see `.env.example`), and a setting that quietly produced no
 * delivery in an emergency would be worse than not offering it at all.
 */
export const DELIVERY_METHOD: EmergencyDeliveryMethod = 'manual';

/** What the screen says about how an alert travels, before and after use. */
export function describeDeliveryMethod(method: EmergencyDeliveryMethod): string {
  return method === 'manual'
    ? 'Nothing is sent for you. This screen prepares the message and opens it in your own messaging app; it leaves your phone when you press send there.'
    : 'Automatic sending is not available in this build, so an alert cannot be transmitted for you.';
}

function formatClockTime(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return '';
  }
  return parsed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/**
 * The honest status of an alert, in plain language.
 *
 * A prepared message is never described as sent, and a failed one always says
 * why: in an emergency the difference between "ready" and "delivered" is the
 * whole question.
 */
export function describeAlertStatus(alert: EmergencyAlert | null): string {
  if (alert === null) {
    return 'No alert has been prepared on this device yet.';
  }
  const at = formatClockTime(alert.updatedAt);
  switch (alert.status) {
    case 'IDLE':
      return 'Ready.';
    case 'CONFIRMING':
      return 'Waiting for you to confirm.';
    case 'QUEUED':
      return `Message prepared at ${at}. It has not been sent.`;
    case 'SENDING':
      return 'Your messaging app was opened with the message. This app cannot confirm whether it was sent.';
    case 'SENT':
      return alert.deliveryConfirmedAt === null
        ? 'Delivery confirmed.'
        : `Delivery confirmed by the provider at ${formatClockTime(alert.deliveryConfirmedAt)}.`;
    case 'FAILED':
      return alert.failureReason ?? 'Nothing was transmitted.';
    default:
      return `Cancelled at ${at}. Nothing was sent.`;
  }
}
