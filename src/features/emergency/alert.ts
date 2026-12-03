/**
 * What an alert is, and how it moves between states.
 *
 * The record keeps every transition, so the screen can only ever report what
 * actually happened. `SENT` exists for a provider that confirms submission;
 * a provider that merely prepares a message must never reach it, and a test
 * asserts that the provider this build ships cannot.
 */

import { createId, nowIso } from '@/lib/utils';
import {
  SCHEMA_VERSION,
  type EmergencyAlert,
  type EmergencyAlertEvent,
  type EmergencyAlertStatus,
  type EmergencyDeliveryMethod,
  type EncryptedPayload,
} from '@/types';

export interface AlertChanges {
  readonly locationConsentGranted?: boolean;
  readonly locationPayload?: EncryptedPayload | null;
  readonly providerReference?: string | null;
  readonly failureReason?: string | null;
  readonly deliveryConfirmedAt?: string | null;
}

export function createAlert(deliveryMethod: EmergencyDeliveryMethod): EmergencyAlert {
  const at = nowIso();
  return {
    id: createId(),
    schemaVersion: SCHEMA_VERSION,
    status: 'IDLE',
    deliveryMethod,
    events: [
      { id: createId(), status: 'IDLE', at, detail: 'The emergency screen was opened.' },
    ],
    locationConsentGranted: false,
    locationPayload: null,
    providerReference: null,
    failureReason: null,
    deliveryConfirmedAt: null,
    createdAt: at,
    updatedAt: at,
  };
}

/**
 * Appends a transition. Events are never rewritten or removed: the history is
 * the evidence of what was attempted, including the attempts that failed.
 */
export function transition(
  alert: EmergencyAlert,
  status: EmergencyAlertStatus,
  detail: string,
  changes: AlertChanges = {},
): EmergencyAlert {
  const at = nowIso();
  const event: EmergencyAlertEvent = { id: createId(), status, at, detail };
  return {
    ...alert,
    ...changes,
    status,
    events: [...alert.events, event],
    updatedAt: at,
  };
}
