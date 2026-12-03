import type { ThemePreference } from '@/types';
import { SETTINGS_STORAGE_KEY, THEME_PREFERENCES } from './types';

export type ResolvedTheme = 'light' | 'dark';

/** The attribute the stylesheet switches on. */
export const THEME_ATTRIBUTE = 'data-theme';

export function resolveTheme(preference: ThemePreference, prefersDark: boolean): ResolvedTheme {
  if (preference === 'system') {
    return prefersDark ? 'dark' : 'light';
  }
  return preference;
}

export function prefersDarkColourScheme(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

/** Applies a resolved theme to the document element. */
export function applyTheme(theme: ResolvedTheme, root?: HTMLElement): void {
  const target = root ?? (typeof document === 'undefined' ? null : document.documentElement);
  if (target === null) {
    return;
  }
  target.setAttribute(THEME_ATTRIBUTE, theme);
  // Lets the browser theme native form controls and the address bar.
  target.style.colorScheme = theme;
}

/**
 * Inline script injected before first paint.
 *
 * It is intentionally tiny, defensive and dependency free: it must never throw,
 * because a failure here would leave the app unstyled. It reads the same storage
 * key as `SettingsRepository`, built from the shared constants so the two can
 * never drift apart.
 */
export function buildThemeBootstrapScript(): string {
  const key = JSON.stringify(SETTINGS_STORAGE_KEY);
  const allowed = JSON.stringify(THEME_PREFERENCES);
  return [
    '(function(){try{',
    `var k=${key},allowed=${allowed},pref='system';`,
    'var raw=window.localStorage.getItem(k);',
    'if(raw){var parsed=JSON.parse(raw);',
    "if(parsed&&allowed.indexOf(parsed.theme)!==-1){pref=parsed.theme;}}",
    "var dark=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches;",
    "var resolved=pref==='system'?(dark?'dark':'light'):pref;",
    "var root=document.documentElement;",
    `root.setAttribute('${THEME_ATTRIBUTE}',resolved);`,
    'root.style.colorScheme=resolved;',
    "}catch(e){document.documentElement.setAttribute('" + THEME_ATTRIBUTE + "','light');}})();",
  ].join('');
}
