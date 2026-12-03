import { getLocalStorage, readJson, writeJson, type KeyValueStorage } from '@/lib/db/safeStorage';
import type { ApplicationSettings } from '@/types';
import { createDefaultSettings, parseSettings, SETTINGS_STORAGE_KEY } from './types';

/**
 * Settings persistence.
 *
 * Unlike encrypted records, settings are deliberately stored in `localStorage`
 * and read synchronously: the theme must be applied before first paint to avoid
 * a flash of the wrong colour scheme, which an asynchronous store cannot
 * guarantee. Settings contain no personal information.
 */
export interface SettingsRepository {
  load(): ApplicationSettings;
  save(settings: ApplicationSettings): boolean;
  reset(): ApplicationSettings;
}

export function createLocalStorageSettingsRepository(
  storage: KeyValueStorage | null = getLocalStorage(),
): SettingsRepository {
  return {
    load(): ApplicationSettings {
      if (storage === null) {
        return createDefaultSettings();
      }
      return parseSettings(readJson<unknown>(storage, SETTINGS_STORAGE_KEY));
    },

    save(settings: ApplicationSettings): boolean {
      if (storage === null) {
        return false;
      }
      return writeJson(storage, SETTINGS_STORAGE_KEY, settings);
    },

    reset(): ApplicationSettings {
      const defaults = createDefaultSettings();
      if (storage !== null) {
        try {
          storage.removeItem(SETTINGS_STORAGE_KEY);
        } catch {
          // Nothing to recover from: defaults are returned either way.
        }
      }
      return defaults;
    },
  };
}
