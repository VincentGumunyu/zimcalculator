import { afterEach, describe, expect, it, vi } from 'vitest';
import type { KeyValueStorage } from '@/lib/db/safeStorage';
import { createLocalStorageSettingsRepository } from '@/features/settings/repository';
import { supportsVibration, vibrate } from '@/features/settings/haptics';
import {
  applyTheme,
  buildThemeBootstrapScript,
  prefersDarkColourScheme,
  resolveTheme,
  THEME_ATTRIBUTE,
} from '@/features/settings/theme';
import {
  AUTO_LOCK_CHOICES,
  createDefaultSettings,
  parseSettings,
  SETTINGS_STORAGE_KEY,
  SUPPORTED_LANGUAGES,
  THEME_PREFERENCES,
} from '@/features/settings/types';
import { SCHEMA_VERSION, type ApplicationSettings } from '@/types';
import { isIsoTimestamp } from '@/lib/validation/guards';

function createMemoryStorage(initial: Record<string, string> = {}): KeyValueStorage & {
  readonly entries: Map<string, string>;
} {
  const entries = new Map(Object.entries(initial));
  return {
    entries,
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => {
      entries.set(key, value);
    },
    removeItem: (key) => {
      entries.delete(key);
    },
  };
}

const refusingStorage: KeyValueStorage = {
  getItem: () => null,
  setItem: () => {
    throw new Error('QuotaExceededError');
  },
  removeItem: () => {
    throw new Error('SecurityError');
  },
};

/**
 * Compares settings against the defaults while ignoring `updatedAt`.
 * `updatedAt` is always "now", so two calls made a millisecond apart are both
 * correct; the timestamp is checked for validity instead of equality.
 */
function expectDefaults(actual: ApplicationSettings): void {
  const defaults = createDefaultSettings();
  expect({ ...actual, updatedAt: '' }).toEqual({ ...defaults, updatedAt: '' });
  expect(isIsoTimestamp(actual.updatedAt)).toBe(true);
}

describe('default settings', () => {
  it('starts on the system theme, with haptics on and a five minute lock', () => {
    const settings = createDefaultSettings();
    expect(settings).toMatchObject({
      schemaVersion: SCHEMA_VERSION,
      theme: 'system',
      hapticsEnabled: true,
      autoLockMinutes: 5,
      language: 'en',
    });
    expect(Number.isNaN(new Date(settings.updatedAt).getTime())).toBe(false);
  });

  it('offers a coherent set of choices', () => {
    expect(THEME_PREFERENCES).toEqual(['system', 'light', 'dark']);
    expect(SUPPORTED_LANGUAGES).toEqual(['en', 'sn', 'nd']);
    // Shona and Ndebele are the two languages the pilot is built for; keeping
    // them in the list is what makes the choice real rather than aspirational.
    expect(AUTO_LOCK_CHOICES[0]).toBe(0);
    expect(AUTO_LOCK_CHOICES).toContain(5);
  });
});

describe('parseSettings', () => {
  it('falls back to defaults for anything that is not an object', () => {
    expectDefaults(parseSettings(null));
    expectDefaults(parseSettings('settings'));
    expectDefaults(parseSettings([]));
  });

  it('fills in every missing field', () => {
    expectDefaults(parseSettings({}));
  });

  it('keeps valid values', () => {
    const parsed = parseSettings({
      theme: 'dark',
      hapticsEnabled: false,
      autoLockMinutes: 30,
      language: 'sn',
      angleMode: 'rad',
      updatedAt: '2026-01-02T03:04:05.000Z',
    });
    expect(parsed).toEqual({
      schemaVersion: SCHEMA_VERSION,
      theme: 'dark',
      hapticsEnabled: false,
      autoLockMinutes: 30,
      language: 'sn',
      angleMode: 'rad',
      updatedAt: '2026-01-02T03:04:05.000Z',
    });
  });

  it('replaces each invalid field individually', () => {
    const defaults = createDefaultSettings();
    const parsed = parseSettings({
      theme: 'sepia',
      hapticsEnabled: 'yes',
      autoLockMinutes: 7,
      language: 'fr',
      angleMode: 'gradians',
      updatedAt: 1735787045000,
    });
    expect(parsed.theme).toBe(defaults.theme);
    expect(parsed.hapticsEnabled).toBe(defaults.hapticsEnabled);
    expect(parsed.autoLockMinutes).toBe(defaults.autoLockMinutes);
    expect(parsed.language).toBe(defaults.language);
    expect(parsed.angleMode).toBe(defaults.angleMode);
    expect(parsed.updatedAt).toBe(defaults.updatedAt);
  });

  it('never trusts the stored schema version', () => {
    expect(parseSettings({ schemaVersion: 99 }).schemaVersion).toBe(SCHEMA_VERSION);
  });

  it('ignores unknown keys rather than persisting them forward', () => {
    const parsed = parseSettings({ theme: 'light', emergencyContact: '+263...' });
    expect(Object.keys(parsed).sort()).toEqual([
      'angleMode',
      'autoLockMinutes',
      'hapticsEnabled',
      'language',
      'schemaVersion',
      'theme',
      'updatedAt',
    ]);
  });
});


describe('settings repository', () => {
  it('returns defaults when nothing has been saved yet', () => {
    const repository = createLocalStorageSettingsRepository(createMemoryStorage());
    expectDefaults(repository.load());
  });

  it('round-trips a saved preference', () => {
    const storage = createMemoryStorage();
    const repository = createLocalStorageSettingsRepository(storage);
    const saved = { ...createDefaultSettings(), theme: 'dark' as const, language: 'nd' as const };

    expect(repository.save(saved)).toBe(true);
    expect(repository.load()).toEqual(saved);
    expect(storage.entries.has(SETTINGS_STORAGE_KEY)).toBe(true);
  });

  it('resets by removing the stored payload', () => {
    const storage = createMemoryStorage();
    const repository = createLocalStorageSettingsRepository(storage);
    repository.save({ ...createDefaultSettings(), theme: 'light' });

    expectDefaults(repository.reset());
    expect(storage.entries.has(SETTINGS_STORAGE_KEY)).toBe(false);
  });

  it('survives corrupt storage', () => {
    const repository = createLocalStorageSettingsRepository(
      createMemoryStorage({ [SETTINGS_STORAGE_KEY]: '{oops' }),
    );
    expectDefaults(repository.load());
  });

  it('degrades to in-memory defaults when storage is unavailable', () => {
    const repository = createLocalStorageSettingsRepository(null);
    expectDefaults(repository.load());
    expect(repository.save(createDefaultSettings())).toBe(false);
    expectDefaults(repository.reset());
  });

  it('reports a failed write rather than pretending it worked', () => {
    const repository = createLocalStorageSettingsRepository(refusingStorage);
    expect(repository.save(createDefaultSettings())).toBe(false);
  });
});

describe('theme', () => {
  it('resolves the system preference and honours an explicit choice', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme('light', true)).toBe('light');
  });

  it('applies the resolved theme to an element', () => {
    const element = document.createElement('div');
    applyTheme('dark', element);
    expect(element.getAttribute(THEME_ATTRIBUTE)).toBe('dark');
    expect(element.style.colorScheme).toBe('dark');
  });

  it('reads the operating system preference without throwing', () => {
    expect(typeof prefersDarkColourScheme()).toBe('boolean');
  });
});

describe('theme bootstrap script', () => {
  /** Runs the injected script exactly as the browser would. */
  function runBootstrapScript(): void {
    new Function(buildThemeBootstrapScript())();
  }

  afterEach(() => {
    document.documentElement.removeAttribute(THEME_ATTRIBUTE);
    document.documentElement.style.removeProperty('color-scheme');
  });

  it('reads the same storage key the repository writes', () => {
    expect(buildThemeBootstrapScript()).toContain(JSON.stringify(SETTINGS_STORAGE_KEY));
    expect(buildThemeBootstrapScript()).toContain(THEME_ATTRIBUTE);
  });

  it('applies a stored explicit theme before first paint', () => {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ theme: 'dark' }));
    runBootstrapScript();
    expect(document.documentElement.getAttribute(THEME_ATTRIBUTE)).toBe('dark');
  });

  it('ignores an unsupported stored theme', () => {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ theme: 'sepia' }));
    runBootstrapScript();
    expect(document.documentElement.getAttribute(THEME_ATTRIBUTE)).toBe('light');
  });

  it('never throws, however broken the stored payload is', () => {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, '{not json');
    expect(() => runBootstrapScript()).not.toThrow();
    // The fallback still paints a themed document, so the app is never unstyled.
    expect(document.documentElement.getAttribute(THEME_ATTRIBUTE)).toBe('light');
  });
});

describe('haptics', () => {
  it('is feature detected', () => {
    expect(supportsVibration()).toBe(true);
  });

  it('stays silent when the user has switched haptics off', () => {
    const buzz = vi.spyOn(navigator, 'vibrate');
    expect(vibrate(false)).toBe(false);
    expect(buzz).not.toHaveBeenCalled();
  });

  it('buzzes with the requested pattern when enabled', () => {
    const buzz = vi.spyOn(navigator, 'vibrate').mockReturnValue(true);
    expect(vibrate(true, 20)).toBe(true);
    expect(buzz).toHaveBeenCalledWith(20);
  });

  it('reports refusal instead of throwing when the device blocks vibration', () => {
    vi.spyOn(navigator, 'vibrate').mockImplementation(() => {
      throw new Error('NotAllowedError');
    });
    expect(vibrate(true)).toBe(false);
  });

  it('reports refusal when the browser accepts the call but declines the pulse', () => {
    vi.spyOn(navigator, 'vibrate').mockReturnValue(false);
    expect(vibrate(true)).toBe(false);
  });
});
