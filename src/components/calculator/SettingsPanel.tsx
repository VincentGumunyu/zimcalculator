'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { InformationIcon } from '@/components/ui/icons';
import { supportsVibration } from '@/features/settings/haptics';
import { useSettings } from '@/features/settings/SettingsContext';
import type { ThemePreference } from '@/types';

const THEME_OPTIONS: readonly { readonly value: ThemePreference; readonly label: string; readonly hint: string }[] = [
  { value: 'system', label: 'Match the device', hint: 'Follow the phone setting' },
  { value: 'light', label: 'Light', hint: 'Always light' },
  { value: 'dark', label: 'Dark', hint: 'Always dark' },
];

/**
 * Appearance and feedback settings.
 *
 * Only settings whose effect is actually implemented are shown here. A control
 * that silently does nothing is worse than no control at all, so language and
 * private-area options are added in the phases that implement them.
 */
export function SettingsPanel() {
  const { settings, updateSettings, resetSettings, isPersistent } = useSettings();
  const [vibrationSupported, setVibrationSupported] = useState(false);

  // Feature detection must not run during server rendering.
  useEffect(() => {
    setVibrationSupported(supportsVibration());
  }, []);

  return (
    <div className="flex flex-col gap-6">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-semibold text-app-text">Appearance</legend>
        {THEME_OPTIONS.map((option) => (
          <label
            key={option.value}
            className="flex min-h-11 cursor-pointer items-center gap-3 rounded-2xl border border-app-border bg-app-surface-muted px-3 py-2 has-checked:border-app-primary has-checked:bg-app-primary-soft"
          >
            <input
              type="radio"
              name="theme-preference"
              value={option.value}
              checked={settings.theme === option.value}
              onChange={() => updateSettings({ theme: option.value })}
              className="h-4 w-4 accent-app-primary"
            />
            <span className="flex flex-col">
              <span className="text-sm font-medium text-app-text">{option.label}</span>
              <span className="text-xs text-app-secondary">{option.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold text-app-text">Feedback</h3>
        <label className="flex min-h-11 items-center justify-between gap-4 rounded-2xl border border-app-border bg-app-surface-muted px-3 py-2">
          <span className="flex flex-col">
            <span className="text-sm font-medium text-app-text">Vibration</span>
            <span className="text-xs text-app-secondary">
              {vibrationSupported
                ? 'A short buzz each time you press a key'
                : 'This device does not support vibration'}
            </span>
          </span>
          <input
            type="checkbox"
            role="switch"
            aria-label="Vibration feedback"
            checked={settings.hapticsEnabled && vibrationSupported}
            disabled={!vibrationSupported}
            onChange={(event) => updateSettings({ hapticsEnabled: event.target.checked })}
            className={
              'relative h-6 w-11 shrink-0 appearance-none rounded-full bg-app-border transition-colors ' +
              'after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full ' +
              'after:bg-white after:transition-transform checked:bg-app-primary checked:after:translate-x-5 ' +
              'disabled:opacity-50'
            }
          />
        </label>
      </div>

      {isPersistent ? null : (
        <p className="flex items-start gap-2 rounded-2xl border border-app-border bg-app-surface-muted px-3 py-2 text-xs text-app-secondary">
          <InformationIcon className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            This browser is blocking local storage, so these settings will not be remembered. It
            usually means private browsing is switched on.
          </span>
        </p>
      )}

      <div className="border-t border-app-border pt-4">
        <Button variant="ghost" fullWidth onClick={resetSettings} data-testid="settings-reset">
          Restore default settings
        </Button>
      </div>
    </div>
  );
}
