import { nowIso } from '@/lib/utils';
import {
  SCHEMA_VERSION,
  type AngleMode,
  type ApplicationSettings,
  type SupportedLanguage,
  type ThemePreference,
} from '@/types';

/** Versioned storage key for application settings. */
export const SETTINGS_STORAGE_KEY = 'zimcalculator.application.settings.v1';

export const THEME_PREFERENCES: readonly ThemePreference[] = ['system', 'light', 'dark'];
export const SUPPORTED_LANGUAGES: readonly SupportedLanguage[] = ['en', 'sn', 'nd'];
export const ANGLE_MODES: readonly AngleMode[] = ['deg', 'rad'];

/** Minutes of inactivity offered in settings. `0` disables automatic locking. */
export const AUTO_LOCK_CHOICES: readonly number[] = [0, 1, 5, 15, 30];

/**
 * Factory rather than a constant so that `updatedAt` is the moment the settings
 * were actually created, not the moment the module was bundled.
 */
export function createDefaultSettings(): ApplicationSettings {
  return {
    schemaVersion: SCHEMA_VERSION,
    theme: 'system',
    hapticsEnabled: true,
    autoLockMinutes: 5,
    language: 'en',
    angleMode: 'deg',
    updatedAt: nowIso(),
  };
}

/**
 * Validates settings read from storage.
 *
 * A field that fails validation falls back to its default instead of being
 * accepted, so a partially corrupt payload never produces an unusable UI.
 */
export function parseSettings(value: unknown): ApplicationSettings {
  const defaults = createDefaultSettings();

  if (typeof value !== 'object' || value === null) {
    return defaults;
  }

  const candidate = value as Record<string, unknown>;

  return {
    schemaVersion: SCHEMA_VERSION,
    theme: THEME_PREFERENCES.includes(candidate['theme'] as ThemePreference)
      ? (candidate['theme'] as ThemePreference)
      : defaults.theme,
    hapticsEnabled:
      typeof candidate['hapticsEnabled'] === 'boolean'
        ? candidate['hapticsEnabled']
        : defaults.hapticsEnabled,
    autoLockMinutes: AUTO_LOCK_CHOICES.includes(candidate['autoLockMinutes'] as number)
      ? (candidate['autoLockMinutes'] as number)
      : defaults.autoLockMinutes,
    language: SUPPORTED_LANGUAGES.includes(candidate['language'] as SupportedLanguage)
      ? (candidate['language'] as SupportedLanguage)
      : defaults.language,
    angleMode: ANGLE_MODES.includes(candidate['angleMode'] as AngleMode)
      ? (candidate['angleMode'] as AngleMode)
      : defaults.angleMode,
    updatedAt: typeof candidate['updatedAt'] === 'string' ? candidate['updatedAt'] : defaults.updatedAt,
  };
}
