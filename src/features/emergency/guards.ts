/**
 * Validation for records this feature reads back from the vault.
 *
 * A record that fails these checks is dropped rather than shown: after a
 * partial write or a hand-edited value, an unvalidated object reaching the
 * emergency screen could display a number that is not the one the user saved.
 */

import {
  isBoolean,
  isEncryptedPayload,
  isIsoTimestamp,
  isNonEmptyString,
  isPositiveInteger,
  isRecord,
  oneOf,
} from '@/lib/validation/guards';
import type {
  EmergencyAlert,
  EmergencyAlertEvent,
  EmergencyAlertStatus,
  EmergencyDeliveryMethod,
  TrustedContact,
} from '@/types';

const ALERT_STATUSES: readonly EmergencyAlertStatus[] = [
  'IDLE',
  'CONFIRMING',
  'QUEUED',
  'SENDING',
  'SENT',
  'FAILED',
  'CANCELLED',
];

const DELIVERY_METHODS: readonly EmergencyDeliveryMethod[] = ['manual', 'gateway'];

export function isTrustedContact(value: unknown): value is TrustedContact {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isNonEmptyString(value['id']) &&
    isPositiveInteger(value['schemaVersion']) &&
    isNonEmptyString(value['displayName']) &&
    isNonEmptyString(value['phoneNumber']) &&
    typeof value['relationship'] === 'string' &&
    isBoolean(value['isPrimary']) &&
    isIsoTimestamp(value['createdAt']) &&
    isIsoTimestamp(value['updatedAt'])
  );
}

export function isEmergencyAlertEvent(value: unknown): value is EmergencyAlertEvent {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isNonEmptyString(value['id']) &&
    oneOf(value['status'], ALERT_STATUSES) &&
    isIsoTimestamp(value['at']) &&
    typeof value['detail'] === 'string'
  );
}

export function isEmergencyAlert(value: unknown): value is EmergencyAlert {
  if (!isRecord(value)) {
    return false;
  }
  const events = value['events'];
  return (
    isNonEmptyString(value['id']) &&
    isPositiveInteger(value['schemaVersion']) &&
    oneOf(value['status'], ALERT_STATUSES) &&
    oneOf(value['deliveryMethod'], DELIVERY_METHODS) &&
    Array.isArray(events) &&
    events.every(isEmergencyAlertEvent) &&
    isBoolean(value['locationConsentGranted']) &&
    (value['locationPayload'] === null || isEncryptedPayload(value['locationPayload'])) &&
    (value['providerReference'] === null || typeof value['providerReference'] === 'string') &&
    (value['failureReason'] === null || typeof value['failureReason'] === 'string') &&
    (value['deliveryConfirmedAt'] === null || isIsoTimestamp(value['deliveryConfirmedAt'])) &&
    isIsoTimestamp(value['createdAt']) &&
    isIsoTimestamp(value['updatedAt'])
  );
}
