import type { EncryptedPayload } from './crypto';

/**
 * Delivery state machine for an emergency alert (section 7).
 *
 * Only the states that apply to the selected delivery method are used, and a
 * `SENT` status is never reached until a provider has confirmed submission.
 */
export type EmergencyAlertStatus =
  | 'IDLE'
  | 'CONFIRMING'
  | 'QUEUED'
  | 'SENDING'
  | 'SENT'
  | 'FAILED'
  | 'CANCELLED';

/** Delivery mechanisms. `manual` never transmits; it prepares a message. */
export type EmergencyDeliveryMethod = 'manual' | 'gateway';

/**
 * A trusted contact chosen by the user.
 *
 * `displayName` and `phoneNumber` form the encrypted payload: neither is ever
 * written to plaintext metadata.
 */
export interface TrustedContact {
  readonly id: string;
  readonly schemaVersion: number;
  readonly displayName: string;
  readonly phoneNumber: string;
  readonly relationship: string;
  readonly isPrimary: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/**
 * One step of the emergency alert state machine. Append-only, so an alert's
 * full history is retained and the UI can never claim a delivery that did not
 * happen.
 */
export interface EmergencyAlertEvent {
  readonly id: string;
  readonly status: EmergencyAlertStatus;
  readonly at: string;
  /** Human readable, localised explanation of the transition. */
  readonly detail: string;
}

/**
 * An emergency alert attempt.
 *
 * `deliveryConfirmedAt` is set only after the delivery provider confirms
 * successful submission, never on optimistic UI feedback.
 */
export interface EmergencyAlert {
  readonly id: string;
  readonly schemaVersion: number;
  readonly status: EmergencyAlertStatus;
  readonly deliveryMethod: EmergencyDeliveryMethod;
  readonly events: readonly EmergencyAlertEvent[];
  /** `true` only when the user explicitly consented to sharing location. */
  readonly locationConsentGranted: boolean;
  /** Encrypted location description, or `null` when nothing was shared. */
  readonly locationPayload: EncryptedPayload | null;
  /** Provider reference returned on confirmed delivery, if any. */
  readonly providerReference: string | null;
  /** Plain-language reason shown to the user when delivery fails. */
  readonly failureReason: string | null;
  readonly deliveryConfirmedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
