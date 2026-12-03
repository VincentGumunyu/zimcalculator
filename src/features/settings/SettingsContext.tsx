'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { isStorageAvailable } from '@/lib/db/safeStorage';
import { nowIso } from '@/lib/utils';
import type { ApplicationSettings } from '@/types';
import { createLocalStorageSettingsRepository, type SettingsRepository } from './repository';
import { applyTheme, resolveTheme, type ResolvedTheme } from './theme';
import { createDefaultSettings } from './types';

export interface SettingsContextValue {
  settings: ApplicationSettings;
  /** Resolved light/dark value actually applied to the document. */
  theme: ResolvedTheme;
  /**
   * `false` when the browser refused persistent storage. Exposed so screens can
   * tell the user honestly that their preference will not survive a reload.
   */
  isPersistent: boolean;
  updateSettings: (patch: Partial<Omit<ApplicationSettings, 'schemaVersion' | 'updatedAt'>>) => void;
  resetSettings: () => void;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function SettingsProvider({ children }: { readonly children: ReactNode }) {
  // Server rendering and the first client render both use defaults, so the
  // markup matches. The real values are loaded in an effect below.
  const [settings, setSettings] = useState<ApplicationSettings>(createDefaultSettings);
  const [isPersistent, setIsPersistent] = useState(true);
  const [prefersDark, setPrefersDark] = useState(false);

  // Created once, lazily: probing storage on every render would be wasteful.
  const repository = useRef<SettingsRepository | null>(null);
  if (repository.current === null) {
    repository.current = createLocalStorageSettingsRepository();
  }

  useEffect(() => {
    const store = repository.current;
    if (store === null) {
      return;
    }
    setSettings(store.load());
    setIsPersistent(isStorageAvailable());
  }, []);

  // Track the operating system preference so `theme: 'system'` stays live.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    setPrefersDark(query.matches);
    const listener = (event: MediaQueryListEvent) => setPrefersDark(event.matches);
    query.addEventListener('change', listener);
    return () => query.removeEventListener('change', listener);
  }, []);

  const theme = resolveTheme(settings.theme, prefersDark);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const updateSettings = useCallback<SettingsContextValue['updateSettings']>((patch) => {
    setSettings((current) => {
      const next: ApplicationSettings = { ...current, ...patch, updatedAt: nowIso() };
      const persisted = repository.current?.save(next) ?? false;
      setIsPersistent(persisted);
      return next;
    });
  }, []);

  const resetSettings = useCallback(() => {
    const store = repository.current;
    setSettings(store === null ? createDefaultSettings() : store.reset());
    setIsPersistent(isStorageAvailable());
  }, []);

  const value = useMemo<SettingsContextValue>(
    () => ({ settings, theme, isPersistent, updateSettings, resetSettings }),
    [settings, theme, isPersistent, updateSettings, resetSettings],
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

/**
 * Reads the shared settings context.
 *
 * Throws when used outside the provider: this is a programming error in the
 * application shell, not user data, so an explicit failure is appropriate.
 */
export function useSettings(): SettingsContextValue {
  const context = useContext(SettingsContext);
  if (context === null) {
    throw new Error('useSettings must be used inside <SettingsProvider>.');
  }
  return context;
}
