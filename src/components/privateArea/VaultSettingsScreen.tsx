'use client';

import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { Card, CardHeading } from '@/components/ui/Card';
import {
  PIN_MAX_LENGTH,
  NEW_PIN_MIN_LENGTH,
  isValidNewPin,
  type ChangePinOutcome,
  type VaultWipePart,
  type VaultWipeResult,
} from '@/features/privateArea';
import { useSettings } from '@/features/settings/SettingsContext';
import { AUTO_LOCK_CHOICES } from '@/features/settings/types';
import { VaultPanel } from './VaultPanel';

/**
 * Lock settings, kept out of the vault's front page.
 *
 * The copy is deliberately plain and honest. It names what the lock protects
 * and, just as importantly, what it does not: a safety feature that oversells
 * itself is more dangerous than no feature, because it changes what somebody is
 * willing to risk.
 */

const AUTO_LOCK_LABELS: Record<number, string> = {
  0: 'Never',
  1: 'After 1 minute',
  5: 'After 5 minutes',
  15: 'After 15 minutes',
  30: 'After 30 minutes',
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
}

export function VaultSettingsScreen({
  onChangePin,
  onForget,
  onWipeAllData,
  onLock,
  onBack,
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
        <h2 className="text-lg font-semibold text-app-primary-on">Vault settings</h2>
        <Button
          variant="onPrimary"
          onClick={onLock}
          aria-label="Lock vault and return to calculator"
          data-testid="private-area-lock"
        >
          Lock now
        </Button>
      </header>

      <Card>
        <CardHeading>Unlocked on this device</CardHeading>
        <p className="pt-2 text-sm text-app-secondary">
          {settings.autoLockMinutes === 0
            ? 'It stays open until you lock it.'
            : `It closes by itself after ${settings.autoLockMinutes} minute${
                settings.autoLockMinutes === 1 ? '' : 's'
              } without use, and whenever you leave the app.`}
        </p>
        <p className="pt-2 text-xs text-app-secondary">
          Nothing here is uploaded. Everything stays encrypted on this device and is only readable
          while it is unlocked.
        </p>
      </Card>

      <Card>
        <CardHeading id="private-area-code-heading">Your code</CardHeading>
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
          <p className="text-xs text-app-secondary">
            Choose a code of {NEW_PIN_MIN_LENGTH} to {PIN_MAX_LENGTH} digits. Changing the code
            keeps everything you already saved (including vaults originally created with a 4-digit
            code).
          </p>
          <Button type="submit" variant="primary" disabled={busy} data-testid="private-area-save-pin">
            {busy ? 'Saving…' : 'Save the new code'}
          </Button>
          <p role="status" className="min-h-5 text-sm text-app-secondary">
            {message ?? ''}
          </p>
        </form>
      </Card>

      <Card>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-semibold text-app-text">Close by itself</legend>
          {AUTO_LOCK_CHOICES.map((choice) => (
            <label
              key={choice}
              className="flex min-h-11 cursor-pointer items-center gap-3 rounded-2xl border border-app-border bg-app-surface-muted px-3 py-2 has-checked:border-app-primary has-checked:bg-app-primary-soft"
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
              <span className="text-sm text-app-text">
                {AUTO_LOCK_LABELS[choice] ?? `After ${choice} minutes`}
              </span>
            </label>
          ))}
        </fieldset>
      </Card>

      <Card>
        <CardHeading>What this does and does not protect</CardHeading>
        <ul className="list-disc space-y-1 pl-5 pt-2 text-xs text-app-secondary">
          <li>Your code is never stored. It is only used to unlock what is saved here.</li>
          <li>
            A short code can still be guessed by somebody holding this phone, so a longer one is
            safer.
          </li>
          <li>
            Anyone who watches you type it, or who picks the phone up while the area is open, can
            read what is inside.
          </li>
          <li>Leaving the app closes the area, and coming back never opens it by itself.</li>
        </ul>
      </Card>

      <Card>
        <CardHeading>Reset authentication (remove PIN only)</CardHeading>
        <p className="pt-2 text-xs text-app-secondary">
          Removes your PIN lock from this device so the code stops unlocking the area. Existing
          encrypted records become permanently unreadable, but raw encrypted blobs remain in browser
          storage unless you delete all vault data below.
        </p>
        {confirmingForget ? (
          <div className="flex flex-col gap-3 pt-2">
            <p className="text-sm text-app-secondary">
              The code is deleted and anything saved behind it becomes unreadable. This cannot be
              undone.
            </p>
            <div className="flex gap-2">
              <Button variant="danger" onClick={onForget} data-testid="private-area-forget-confirm">
                Delete the code
              </Button>
              <Button
                variant="secondary"
                onClick={() => setConfirmingForget(false)}
                data-testid="private-area-forget-cancel"
              >
                Keep it
              </Button>
            </div>
          </div>
        ) : (
          <Button
            variant="ghost"
            fullWidth
            className="mt-2"
            onClick={() => setConfirmingForget(true)}
            data-testid="private-area-forget"
          >
            Remove the code
          </Button>
        )}
      </Card>

      <Card>
        <CardHeading>Permanently delete all vault data</CardHeading>
        <p className="pt-2 text-xs text-app-secondary">
          Erases all encrypted diary entries, saved drafts, trusted contacts, alert logs, encrypted
          evidence files in IndexedDB, and your vault PIN from this device.
        </p>
        {confirmingWipe ? (
          <div className="flex flex-col gap-3 pt-2">
            <p className="text-sm font-medium text-app-danger">
              Everything inside the vault will be permanently deleted from this device. This cannot
              be undone.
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
      </Card>
    </VaultPanel>
  );
}

/**
 * Code entry used when changing the code.
 *
 * A masked, digits-only field: the platform keyboard is offered as a numeric
 * one, and everything that is not a digit is dropped as it is typed so the
 * value can be validated with exactly the same rule the keypad gesture uses.
 */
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
