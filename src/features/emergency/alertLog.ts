/**
 * What happened the last time the emergency screen was used.
 *
 * Stored for the same reason the alert keeps its events: after an emergency,
 * the user is entitled to know what was attempted and what was not, and an
 * app that forgets is an app that can be contradicted.
 */

import type { VaultStore } from '@/features/privateArea';
import type { EmergencyAlert } from '@/types';
import { isEmergencyAlert } from './guards';
import { EMERGENCY_ALERT_KIND } from './types';

export interface AlertLog {
  /** The most recently prepared alert, or `null` when there is none. */
  latest(): Promise<EmergencyAlert | null>;
  /** Returns `false` when the write did not reach storage. */
  save(alert: EmergencyAlert): Promise<boolean>;
}

export function createAlertLog(vault: VaultStore): AlertLog {
  return {
    async latest(): Promise<EmergencyAlert | null> {
      const records = await vault.list<unknown>(EMERGENCY_ALERT_KIND);
      const alerts = records.filter(isEmergencyAlert);
      let newest: EmergencyAlert | null = null;
      for (const alert of alerts) {
        if (newest === null || alert.createdAt > newest.createdAt) {
          newest = alert;
        }
      }
      return newest;
    },

    async save(alert: EmergencyAlert): Promise<boolean> {
      return (await vault.put(EMERGENCY_ALERT_KIND, alert, alert.id)) !== null;
    },
  };
}
