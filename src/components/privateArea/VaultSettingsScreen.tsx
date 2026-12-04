'use client';

import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import {
  NEW_PIN_MIN_LENGTH,
  PIN_MAX_LENGTH,
  isValidNewPin,
  type ChangePinOutcome,
  type VaultWipePart,
  type VaultWipeResult,
} from '@/features/privateArea';
import { useSettings } from '@/features/settings/SettingsContext';
import {
  AUTO_LOCK_CHOICES,
  SUPPORTED_LANGUAGES,
  THEME_PREFERENCES,
} from '@/features/settings/types';
import type { SupportedLanguage, ThemePreference } from '@/types';
import type { VaultView } from './VaultHomeScreen';
import { VaultPanel } from './VaultPanel';

/**
 * Organised Vault Settings in four clear categories:
 *  - YOUR SAFETY
 *  - APP ACCESS
 *  - YOUR INFORMATION
 *  - APP PREFERENCES
 *
 * Uses a calm list-based layout with plain English and keeps Lock Now easy to
 * reach while separating permanent deletion from ordinary settings.
 */

const AUTO_LOCK_LABELS: Record<number, string> = {
  0: 'Never',
  1: 'After 1 minute',
  5: 'After 5 minutes',
  15: 'After 15 minutes',
  30: 'After 30 minutes',
};

const LANGUAGE_LABELS: Record<SupportedLanguage, string> = {
  en: 'English',
  sn: 'Shona',
  nd: 'Ndebele',
};

const THEME_LABELS: Record<ThemePreference, string> = {
  system: 'Match device',
  light: 'Light',
  dark: 'Dark',
};

const WIPE_PART_LABELS: Record<VaultWipePart, string> = {
  records: 'encrypted vault records',
  draft: 'encrypted diary draft',
  files: 'encrypted evidence files',
  lock: 'vault PIN lock',
};

export interface VaultSettingsScreenProps {
  readonly onChangePin: (currentPin: string, nextPin: string) => Promise<ChangePinOutcome>;
  readonly onForget: () => void;
  readonly onWipeAllData: () => Promise<VaultWipeResult>;
  readonly onLock: () => void;
  readonly onBack: () => void;
  readonly onNavigate?: (view: VaultView) => void;
}

function SectionHeading({ children }: { readonly children: string }) {
  return (
    <h3 className="px-1 text-xs font-bold uppercase tracking-wider text-app-secondary">
      {children}
    </h3>
  );
}

export function VaultSettingsScreen({
  onChangePin,
  onForget,
  onWipeAllData,
  onLock,
  onBack,
  onNavigate,
}: VaultSettingsScreenProps) {
  const { settings, updateSettings } = useSettings();

  const [currentPin, setCurrentPin] = useState('');
  const [nextPin, setNextPin] = useState('');
  const [repeatPin, setRepeatPin] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmingForget, setConfirmingForget] = useState(false);
  const [confirmingWipe, setConfirmingWipe] = useState(false);
  const [wiping, setWiping] = useState(false);
  const [wipeError, setWipeError] = useState<string | null>(null);

  async function handleWipeAllData(): Promise<void> {
    if (wiping) {
      return;
    }
    setWiping(true);
    setWipeError(null);
    const result = await onWipeAllData();
    setWiping(false);
    if (!result.ok) {
      const failed = result.failedParts.map((part) => WIPE_PART_LABELS[part]).join(', ');
      setWipeError(
        `Deletion was incomplete. Could not erase: ${failed}. Clear this site's data in browser settings to finish erasing.`,
      );
    }
  }

  async function handleChangePin(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) {
      return;
    }
    if (!isValidNewPin(nextPin)) {
      setMessage(`Use between ${NEW_PIN_MIN_LENGTH} and ${PIN_MAX_LENGTH} digits.`);
      return;
    }
    if (nextPin !== repeatPin) {
      setMessage('The two new codes are not the same.');
      return;
    }
    if (nextPin === currentPin) {
      setMessage('Choose a code that is different from the current one.');
      return;
    }

    setBusy(true);
    setMessage(null);
    const outcome = await onChangePin(currentPin, nextPin);
    setBusy(false);

    if (outcome === 'changed') {
      setCurrentPin('');
      setNextPin('');
      setRepeatPin('');
      setMessage('Your code has been changed.');
      return;
    }
    setMessage(
      outcome === 'rejected'
        ? 'That is not the current code.'
        : 'This device could not save the change, so the old code still applies.',
    );
  }

  return (
    <VaultPanel>
      <header className="pt-safe sticky top-0 z-20 flex items-center justify-between gap-2 rounded-3xl bg-app-primary px-4 pb-3 text-app-primary-on shadow-app-header">
        <Button variant="onPrimary" onClick={onBack} data-testid="vault-back">
          Back
        </Button>
        <h2 className="text-lg font-semibold text-app-primary-on">Settings</h2>
        <Button
          variant="onPrimary"
          onClick={onLock}
          aria-label="Lock vault and return to calculator"
          data-testid="private-area-lock"
        >
          Lock now
        </Button>
      </header>

      {/* 1. YOUR SAFETY */}
      <section aria-label="Your safety" className="flex flex-col gap-2">
        <SectionHeading>Your safety</SectionHeading>
        <div className="divide-y divide-app-border rounded-3xl border border-app-border bg-app-surface shadow-app-card">
          <div className="flex items-center justify-between gap-3 px-4 py-3.5">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-app-text">Trusted contacts</p>
              <p className="text-xs text-app-secondary">
                Choose and manage who receives your SOS message.
              </p>
            </div>
            {onNavigate ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onNavigate('emergency')}
                data-testid="settings-open-contacts"
              >
                Manage
              </Button>
            ) : null}
          </div>
          <div className="px-4 py-3.5">
            <p className="text-sm font-semibold text-app-text">Emergency preferences</p>
            <p className="text-xs text-app-secondary">
              SOS messages are reviewed before sending in your messaging app. Location sharing is
              off by default.
            </p>
          </div>
        </div>
      </section>

      {/* 2. APP ACCESS */}
      <section aria-label="App access" className="flex flex-col gap-2">
        <SectionHeading>App access</SectionHeading>
        <div className="divide-y divide-app-border rounded-3xl border border-app-border bg-app-surface shadow-app-card">
          <div className="flex items-center justify-between gap-3 px-4 py-3.5">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-app-text">Lock application</p>
              <p className="text-xs text-app-secondary">
                {settings.autoLockMinutes === 0
                  ? 'It stays open until you lock it.'
                  : `It closes by itself after ${settings.autoLockMinutes} minute${
                      settings.autoLockMinutes === 1 ? '' : 's'
                    } without use, and whenever you leave the app.`}
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={onLock}
              data-testid="settings-lock-now"
            >
              Lock now
            </Button>
          </div>

          <div className="px-4 py-3.5">
            <h4 id="private-area-code-heading" className="text-sm font-semibold text-app-text">
              Change PIN
            </h4>
            <p className="pt-0.5 text-xs text-app-secondary">
              Use {NEW_PIN_MIN_LENGTH} to {PIN_MAX_LENGTH} digits. Changing your PIN keeps all saved
              notes, contacts, and files.
            </p>
            <form
              className="flex flex-col gap-3 pt-3"
              onSubmit={handleChangePin}
              data-testid="private-area-change-pin"
            >
              <PinField
                id="private-area-current-pin"
                label="Current code"
                value={currentPin}
                onChange={setCurrentPin}
              />
              <PinField
                id="private-area-next-pin"
                label="New code"
                value={nextPin}
                onChange={setNextPin}
              />
              <PinField
                id="private-area-repeat-pin"
                label="New code again"
                value={repeatPin}
                onChange={setRepeatPin}
              />
              <Button
                type="submit"
                variant="primary"
                disabled={busy}
                data-testid="private-area-save-pin"
              >
                {busy ? 'Saving…' : 'Save new PIN'}
              </Button>
              <p role="status" className="min-h-4 text-xs text-app-secondary">
                {message ?? ''}
              </p>
            </form>
          </div>

          <fieldset className="flex flex-col gap-2 px-4 py-3.5">
            <legend className="text-sm font-semibold text-app-text">Auto-lock timer</legend>
            <p className="pb-1 text-xs text-app-secondary">
              Close the private area automatically after inactivity.
            </p>
            <div className="flex flex-wrap gap-2">
              {AUTO_LOCK_CHOICES.map((choice) => (
                <label
                  key={choice}
                  className="flex min-h-11 cursor-pointer items-center gap-2 rounded-2xl border border-app-border bg-app-surface-muted px-3 py-1.5 text-xs font-medium text-app-text has-checked:border-app-primary has-checked:bg-app-primary-soft"
                >
                  <input
                    type="radio"
                    name="auto-lock"
                    value={choice}
                    checked={settings.autoLockMinutes === choice}
                    onChange={() => updateSettings({ autoLockMinutes: choice })}
                    data-testid={`private-area-auto-lock-${choice}`}
                    className="h-4 w-4 accent-app-primary"
                  />
                  <span>{AUTO_LOCK_LABELS[choice] ?? `After ${choice} minutes`}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="px-4 py-3.5">
            <p className="text-sm font-semibold text-app-text">Privacy and security</p>
            <ul className="list-disc space-y-1 pl-5 pt-1.5 text-xs text-app-secondary">
              <li>Your PIN is never saved; it only unlocks what is on this device.</li>
              <li>A longer PIN is harder to guess if someone holds your phone.</li>
              <li>Leaving or hiding the app locks the private area right away.</li>
            </ul>
          </div>
        </div>
      </section>

      {/* 3. YOUR INFORMATION */}
      <section aria-label="Your information" className="flex flex-col gap-2">
        <SectionHeading>Your information</SectionHeading>
        <div className="divide-y divide-app-border rounded-3xl border border-app-border bg-app-surface shadow-app-card">
          <div className="px-4 py-3.5">
            <p className="text-sm font-semibold text-app-text">Storage information</p>
            <p className="text-xs text-app-secondary">
              Your diary notes, trusted contacts, and evidence files stay encrypted on this device
              and are never uploaded.
            </p>
          </div>

          {onNavigate ? (
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5">
              <div>
                <p className="text-sm font-semibold text-app-text">Manage private data</p>
                <p className="text-xs text-app-secondary">
                  Review or remove individual diary notes and files.
                </p>
              </div>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onNavigate('diary')}
                  data-testid="settings-open-diary"
                >
                  Diary
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onNavigate('evidence')}
                  data-testid="settings-open-evidence"
                >
                  Evidence
                </Button>
              </div>
            </div>
          ) : null}

          <div className="px-4 py-3.5">
            <p className="text-sm font-semibold text-app-text">Remove PIN lock only</p>
            <p className="pt-0.5 text-xs text-app-secondary">
              Stops your PIN from opening the private area. Saved encrypted records stay in browser
              storage until you delete all data below.
            </p>
            {confirmingForget ? (
              <div className="flex flex-col gap-2 pt-3">
                <p className="text-xs font-medium text-app-danger">
                  Remove the PIN lock? Saved records will become unreadable.
                </p>
                <div className="flex gap-2">
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={onForget}
                    data-testid="private-area-forget-confirm"
                  >
                    Delete the code
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setConfirmingForget(false)}
                    data-testid="private-area-forget-cancel"
                  >
                    Keep it
                  </Button>
                </div>
              </div>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                className="mt-2.5"
                onClick={() => setConfirmingForget(true)}
                data-testid="private-area-forget"
              >
                Remove PIN only
              </Button>
            )}
          </div>
        </div>

        {/* Visually separated permanent deletion block */}
        <div className="rounded-3xl border border-app-danger/40 bg-app-danger-soft/40 p-4">
          <p className="text-sm font-semibold text-app-danger">Permanent deletion</p>
          <p className="pt-1 text-xs text-app-secondary">
            Permanently erases all diary entries, drafts, trusted contacts, SOS logs, evidence
            files, and your PIN from this device.
          </p>
          {confirmingWipe ? (
            <div className="flex flex-col gap-3 pt-3">
              <p className="text-xs font-semibold text-app-danger">
                Everything inside the vault will be permanently deleted. This cannot be undone.
              </p>
              <div className="flex gap-2">
                <Button
                  variant="danger"
                  disabled={wiping}
                  onClick={() => void handleWipeAllData()}
                  data-testid="private-area-wipe-confirm"
                >
                  {wiping ? 'Deleting…' : 'Delete everything'}
                </Button>
                <Button
                  variant="secondary"
                  disabled={wiping}
                  onClick={() => {
                    setConfirmingWipe(false);
                    setWipeError(null);
                  }}
                  data-testid="private-area-wipe-cancel"
                >
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <Button
              variant="danger"
              fullWidth
              className="mt-3"
              onClick={() => {
                setConfirmingWipe(true);
                setWipeError(null);
              }}
              data-testid="private-area-wipe"
            >
              Delete all vault data
            </Button>
          )}
          {wipeError === null ? null : (
            <p
              role="alert"
              data-testid="private-area-wipe-error"
              className="mt-3 rounded-2xl bg-app-danger-soft px-3 py-2 text-xs text-app-text"
            >
              {wipeError}
            </p>
          )}
        </div>
      </section>

      {/* 4. APP PREFERENCES */}
      <section aria-label="App preferences" className="flex flex-col gap-2">
        <SectionHeading>App preferences</SectionHeading>
        <div className="divide-y divide-app-border rounded-3xl border border-app-border bg-app-surface shadow-app-card">
          <fieldset className="flex flex-col gap-2 px-4 py-3.5">
            <legend className="text-sm font-semibold text-app-text">Language</legend>
            <div className="flex flex-wrap gap-2">
              {SUPPORTED_LANGUAGES.map((lang) => (
                <label
                  key={lang}
                  className="flex min-h-11 cursor-pointer items-center gap-2 rounded-2xl border border-app-border bg-app-surface-muted px-3 py-1.5 text-xs font-medium text-app-text has-checked:border-app-primary has-checked:bg-app-primary-soft"
                >
                  <input
                    type="radio"
                    name="app-language"
                    value={lang}
                    checked={settings.language === lang}
                    onChange={() => updateSettings({ language: lang })}
                    data-testid={`settings-language-${lang}`}
                    className="h-4 w-4 accent-app-primary"
                  />
                  <span>{LANGUAGE_LABELS[lang]}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="flex flex-col gap-2 px-4 py-3.5">
            <legend className="text-sm font-semibold text-app-text">Appearance</legend>
            <div className="flex flex-wrap gap-2">
              {THEME_PREFERENCES.map((theme) => (
                <label
                  key={theme}
                  className="flex min-h-11 cursor-pointer items-center gap-2 rounded-2xl border border-app-border bg-app-surface-muted px-3 py-1.5 text-xs font-medium text-app-text has-checked:border-app-primary has-checked:bg-app-primary-soft"
                >
                  <input
                    type="radio"
                    name="app-appearance"
                    value={theme}
                    checked={settings.theme === theme}
                    onChange={() => updateSettings({ theme })}
                    data-testid={`settings-theme-${theme}`}
                    className="h-4 w-4 accent-app-primary"
                  />
                  <span>{THEME_LABELS[theme]}</span>
                </label>
              ))}
            </div>
          </fieldset>
        </div>
      </section>
    </VaultPanel>
  );
}

function PinField({
  id,
  label,
  value,
  onChange,
}: {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
}) {
  return (
    <label htmlFor={id} className="flex flex-col gap-1">
      <span className="text-xs text-app-secondary">{label}</span>
      <input
        id={id}
        type="password"
        inputMode="numeric"
        autoComplete="off"
        maxLength={PIN_MAX_LENGTH}
        value={value}
        onChange={(event) =>
          onChange(event.target.value.replace(/\D+/g, '').slice(0, PIN_MAX_LENGTH))
        }
        className="min-h-11 rounded-2xl border border-app-border bg-app-surface-muted px-3 text-base tabular-nums text-app-text"
      />
    </label>
  );
}
