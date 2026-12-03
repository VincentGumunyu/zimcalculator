import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CalculatorScreen } from '@/components/calculator/CalculatorScreen';
import { HISTORY_STORAGE_KEY } from '@/features/calculator/history';
import {
  DIARY_DRAFT_STORAGE_KEY,
  HELP_CENTRES,
  PRIVATE_AREA_LOCK_STORAGE_KEY,
  VAULT_STORAGE_KEY,
  VERIFIER_PLAINTEXT,
  createSalt,
  createVaultKey,
  deriveKeyFromPin,
  encryptString,
  wrapVaultKey,
} from '@/features/privateArea';
import { SCHEMA_VERSION } from '@/types';
import { SettingsProvider } from '@/features/settings/SettingsContext';
import { SETTINGS_STORAGE_KEY } from '@/features/settings/types';

/**
 * The private area, driven through the real screen.
 *
 * These tests press the same keys a user presses, so they cover the wiring that
 * unit tests cannot see: the gesture reaching the lock, the area covering the
 * calculator, and — the point of the whole design — a wrong code leaving the
 * screen looking exactly like an ordinary calculation.
 *
 * They run against the production work factor, because the React path has no
 * seam for a cheaper one.
 */

/** Any step that derives a key is given room, since PBKDF2 is deliberately slow. */
const CRYPTO = { timeout: 5_000 };

function renderScreen(): void {
  render(
    <SettingsProvider>
      <CalculatorScreen />
    </SettingsProvider>,
  );
}

function press(...ids: readonly string[]): void {
  for (const id of ids) {
    fireEvent.click(screen.getByTestId(id));
  }
}

/** Opens the settings screen from inside the unlocked area. */
function openSettings(): void {
  press('vault-open-settings');
}

/** Types a number on the keypad and finishes it, the way the gesture is made. */
function enterCode(value: string): void {
  press(...[...value].map((digit) => `digit-${digit}`), 'equals');
}

function displayText(): string {
  return screen.getByTestId('calculator-display').textContent ?? '';
}

function areaIsOpen(): boolean {
  return screen.queryByTestId('private-area') !== null;
}

function storedLock(): string {
  return window.localStorage.getItem(PRIVATE_AREA_LOCK_STORAGE_KEY) ?? '';
}

describe('private area - before anything is enrolled', () => {
  it('leaves a single entry as an ordinary calculation', async () => {
    renderScreen();

    enterCode('1234');

    await waitFor(() => expect(displayText()).toBe('1,234'));
    expect(areaIsOpen()).toBe(false);
    // Nothing was created, and the entry was not written into history either.
    expect(storedLock()).toBe('');
    expect(window.localStorage.getItem(HISTORY_STORAGE_KEY)).toBeNull();
  });

  it('still says nothing about the private area on the public screen', async () => {
    renderScreen();
    enterCode('1234');
    await waitFor(() => expect(displayText()).toBe('1,234'));

    const text = document.body.textContent ?? '';
    expect(text).not.toMatch(/private area/i);
    expect(text).not.toMatch(/\bPIN\b/);
    expect(text).not.toContain('263776146416');
    expect(text).not.toContain('DEMONSTRATION MODE');
    expect(screen.queryByRole('button', { name: /private|safety|unlock/i })).toBeNull();
  });

  it('does not offer the lock anywhere in settings', async () => {
    renderScreen();

    press('open-settings');
    const panel = await screen.findByRole('dialog', { name: 'Settings' });

    expect(panel.textContent ?? '').not.toMatch(/auto-?lock/i);
    expect(panel.textContent ?? '').not.toMatch(/private/i);
  });
});

describe('private area - enrolling and unlocking', () => {
  it('does not enrol a new 4-digit code so new vaults require at least 6 digits', async () => {
    renderScreen();

    enterCode('4821');
    enterCode('4821');

    await waitFor(() => expect(displayText()).toBe('4,821'));
    expect(areaIsOpen()).toBe(false);
    expect(storedLock()).toBe('');
  });

  it('creates the area when the same 6-digit code is entered twice in a row', async () => {
    renderScreen();

    enterCode('482193');
    expect(areaIsOpen()).toBe(false);

    enterCode('482193');

    await waitFor(() => expect(areaIsOpen()).toBe(true), CRYPTO);
    expect(screen.getByRole('heading', { name: 'Private area' })).toBeVisible();
    // The code must not be left displayed behind the area.
    expect(displayText()).toBe('0');
    // And it is never written anywhere in the clear.
    expect(storedLock()).not.toBe('');
    expect(storedLock()).not.toContain('482193');
  });

  it('still unlocks an existing legacy 4-digit vault without losing encrypted data', async () => {
    const salt = createSalt();
    const vaultKey = await createVaultKey();
    const kek = await deriveKeyFromPin('4821', salt, 1_000);
    window.localStorage.setItem(
      PRIVATE_AREA_LOCK_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: SCHEMA_VERSION,
        metadata: {
          schemaVersion: SCHEMA_VERSION,
          kdf: 'PBKDF2-SHA256',
          iterations: 1_000,
          salt,
          keyLength: 256,
          cipher: 'AES-GCM',
          nonceLength: 96,
          createdAt: '2026-01-01T00:00:00.000Z',
          lastUnlockedAt: null,
        },
        verifier: await encryptString(kek, VERIFIER_PLAINTEXT, 'zimcalculator.private-area.verifier'),
        wrappedVaultKey: await wrapVaultKey(kek, vaultKey),
      }),
    );

    renderScreen();
    enterCode('4821');

    await waitFor(() => expect(areaIsOpen()).toBe(true), CRYPTO);
    expect(screen.getByRole('heading', { name: 'Private area' })).toBeVisible();
  });

  it('opens with a single entry once the code exists, and locks again on request', async () => {
    renderScreen();
    enterCode('482193');
    enterCode('482193');
    await waitFor(() => expect(areaIsOpen()).toBe(true), CRYPTO);

    fireEvent.click(screen.getByTestId('private-area-lock'));

    await waitFor(() => expect(areaIsOpen()).toBe(false));
    expect(displayText()).toBe('0');

    enterCode('482193');
    await waitFor(() => expect(areaIsOpen()).toBe(true), CRYPTO);
  });

  it('makes a wrong code look exactly like a calculation', async () => {
    renderScreen();
    enterCode('482193');
    enterCode('482193');
    await waitFor(() => expect(areaIsOpen()).toBe(true), CRYPTO);
    fireEvent.click(screen.getByTestId('private-area-lock'));
    await waitFor(() => expect(areaIsOpen()).toBe(false));

    enterCode('123456');

    // 123,456 is what an ordinary calculation shows, and nothing else changes:
    // no message, no alert, no navigation.
    await waitFor(() => expect(displayText()).toBe('123,456'));
    // Long enough for the key derivation behind the guess to have finished, so
    // a code that wrongly opened the area would have opened it by now.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400));
    });

    expect(areaIsOpen()).toBe(false);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(document.body.textContent ?? '').not.toMatch(/wrong|incorrect|invalid|try again/i);
  });
});

describe('private area - inside the area', () => {
  it('keeps a code-shaped entry out of history while ordinary sums are still recorded', async () => {
    renderScreen();
    enterCode('482193');
    enterCode('482193');
    await waitFor(() => expect(areaIsOpen()).toBe(true), CRYPTO);

    // The code has the same shape as a number, and history is stored in plain
    // text, so a code-shaped entry is never written to it.
    expect(window.localStorage.getItem(HISTORY_STORAGE_KEY)).toBeNull();

    fireEvent.click(screen.getByTestId('private-area-lock'));
    await waitFor(() => expect(areaIsOpen()).toBe(false));

    press('digit-7', 'operator-+', 'digit-3', 'equals');
    await waitFor(() => expect(displayText()).toBe('10'));
    await waitFor(() =>
      expect(window.localStorage.getItem(HISTORY_STORAGE_KEY) ?? '').toContain('7+3'),
    );
  });

  it('changes the code from inside the area, enforces 6-12 digits, and refuses a mistyped new one', async () => {
    renderScreen();
    enterCode('482193');
    enterCode('482193');
    await waitFor(() => expect(areaIsOpen()).toBe(true), CRYPTO);

    // Settings is where the code and delete controls live.
    openSettings();

    // A short 4-digit new code is refused cleanly.
    fireEvent.change(screen.getByLabelText('Current code'), { target: { value: '482193' } });
    fireEvent.change(screen.getByLabelText('New code'), { target: { value: '7654' } });
    fireEvent.change(screen.getByLabelText('New code again'), { target: { value: '7654' } });
    fireEvent.click(screen.getByTestId('private-area-save-pin'));
    expect(await screen.findByText('Use between 6 and 12 digits.')).toBeVisible();

    // A new code that was not typed the same way twice is refused before any
    // key is derived.
    fireEvent.change(screen.getByLabelText('New code'), { target: { value: '765432' } });
    fireEvent.change(screen.getByLabelText('New code again'), { target: { value: '765433' } });
    fireEvent.click(screen.getByTestId('private-area-save-pin'));
    expect(await screen.findByText('The two new codes are not the same.')).toBeVisible();

    fireEvent.change(screen.getByLabelText('New code again'), { target: { value: '765432' } });
    fireEvent.click(screen.getByTestId('private-area-save-pin'));
    await waitFor(() => expect(screen.getByText('Your code has been changed.')).toBeVisible(), CRYPTO);

    fireEvent.click(screen.getByTestId('private-area-lock'));
    await waitFor(() => expect(areaIsOpen()).toBe(false));

    // The old code no longer opens anything, and the new one does.
    enterCode('482193');
    await waitFor(() => expect(displayText()).toBe('482,193'));
    expect(areaIsOpen()).toBe(false);

    enterCode('765432');
    await waitFor(() => expect(areaIsOpen()).toBe(true), CRYPTO);
  });

  it('removes the code only after an explicit confirmation', async () => {
    renderScreen();
    enterCode('482193');
    enterCode('482193');
    await waitFor(() => expect(areaIsOpen()).toBe(true), CRYPTO);

    openSettings();

    fireEvent.click(screen.getByTestId('private-area-forget'));
    fireEvent.click(screen.getByTestId('private-area-forget-cancel'));
    await waitFor(() => expect(screen.queryByTestId('private-area-forget-confirm')).toBeNull());
    expect(storedLock()).not.toBe('');

    fireEvent.click(screen.getByTestId('private-area-forget'));
    fireEvent.click(screen.getByTestId('private-area-forget-confirm'));
    await waitFor(() => expect(areaIsOpen()).toBe(false));
    expect(storedLock()).toBe('');

    // With no code left, the gesture is an ordinary calculation again.
    enterCode('482193');
    await waitFor(() => expect(displayText()).toBe('482,193'));
    expect(areaIsOpen()).toBe(false);
  });

  it('permanently deletes vault records, drafts, evidence files and the PIN only after confirmation', async () => {
    renderScreen();
    enterCode('482193');
    enterCode('482193');
    await waitFor(() => expect(areaIsOpen()).toBe(true), CRYPTO);

    // Seed an evidence file so both localStorage vault records and IndexedDB are populated.
    press('vault-open-evidence');
    fireEvent.change(screen.getByTestId('evidence-file-input'), {
      target: { files: [new File(['secret photo'], 'Proof.png', { type: 'image/png' })] },
    });
    await screen.findByText('Proof.png', {}, { timeout: 5_000 });
    expect(window.localStorage.getItem(VAULT_STORAGE_KEY)).not.toBeNull();

    press('evidence-back');
    openSettings();

    // Cancelling keeps everything intact.
    fireEvent.click(screen.getByTestId('private-area-wipe'));
    fireEvent.click(screen.getByTestId('private-area-wipe-cancel'));
    expect(screen.queryByTestId('private-area-wipe-confirm')).toBeNull();
    expect(window.localStorage.getItem(VAULT_STORAGE_KEY)).not.toBeNull();

    // Confirming wipes all encrypted stores and closes the private area.
    fireEvent.click(screen.getByTestId('private-area-wipe'));
    fireEvent.click(screen.getByTestId('private-area-wipe-confirm'));

    await waitFor(() => expect(areaIsOpen()).toBe(false), { timeout: 5_000 });
    expect(window.localStorage.getItem(PRIVATE_AREA_LOCK_STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem(VAULT_STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem(DIARY_DRAFT_STORAGE_KEY)).toBeNull();
  }, 20_000);

  it('closes as soon as the page is hidden', async () => {
    renderScreen();
    enterCode('482193');
    enterCode('482193');
    await waitFor(() => expect(areaIsOpen()).toBe(true), CRYPTO);

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    });
    try {
      fireEvent(document, new Event('visibilitychange'));
      await waitFor(() => expect(areaIsOpen()).toBe(false));
    } finally {
      Reflect.deleteProperty(document, 'visibilityState');
    }
  });

  it('closes by itself after the chosen inactivity period', async () => {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ autoLockMinutes: 1 }));

    // Timers that still advance with real time, so the key derivation can
    // finish while the inactivity timer stays under the test's control.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderScreen();
      enterCode('482193');
      enterCode('482193');
      await waitFor(() => expect(areaIsOpen()).toBe(true), CRYPTO);
      // The policy line lives in settings, so navigate there. The inactivity
      // timer is owned by the hook and keeps running regardless of the view.
      openSettings();
      // The area states the policy it is running under, which also proves the
      // setting was applied before the timer was scheduled.
      await waitFor(() =>
        expect(screen.getByText(/closes by itself after 1 minute/)).toBeVisible(),
      );
      // The effect that schedules the timer runs after the commit, so let it run
      // before moving the clock; otherwise there is no timer to fire.
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      act(() => {
        vi.advanceTimersByTime(60_000);
      });

      expect(areaIsOpen()).toBe(false);
      // Locking removes the decrypted content entirely, not just the frame.
      expect(screen.queryByTestId('private-area')).toBeNull();
      expect(screen.queryByTestId('vault-status')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('private area - navigation inside the area', () => {
  it('lands on the SOS home screen, exposes private-area navigation, and hides settings controls', async () => {
    renderScreen();
    enterCode('482193');
    enterCode('482193');
    await waitFor(() => expect(areaIsOpen()).toBe(true), CRYPTO);

    // The first screen after unlocking is the destination menu, not settings.
    expect(screen.getByTestId('vault-open-emergency')).toBeVisible();
    expect(screen.getByTestId('private-area-lock')).toBeVisible();
    expect(screen.getByTestId('private-area-nav')).toBeVisible();
    expect(screen.queryByTestId('private-area-change-pin')).toBeNull();
    expect(screen.queryByTestId('private-area-forget')).toBeNull();
    expect(screen.queryByLabelText('New code')).toBeNull();

    // Direct navigation bar moves between sections cleanly.
    press('vault-nav-diary');
    expect(screen.getByTestId('diary-back')).toBeVisible();
    expect(screen.getByTestId('vault-nav-diary')).toHaveAttribute('aria-current', 'page');

    press('vault-nav-emergency');
    expect(screen.getByTestId('emergency-help')).toBeVisible();
    expect(screen.getByTestId('vault-nav-emergency')).toHaveAttribute('aria-current', 'page');
  });

  it('returns from the emergency screen to the home screen', async () => {
    renderScreen();
    enterCode('482193');
    enterCode('482193');
    await waitFor(() => expect(areaIsOpen()).toBe(true), CRYPTO);

    press('vault-open-emergency');
    expect(screen.getByTestId('emergency-help')).toBeVisible();

    press('emergency-back');
    expect(screen.getByTestId('vault-open-emergency')).toBeVisible();
    expect(screen.queryByTestId('emergency-help')).toBeNull();
  });

  it('prepares an SOS message for review without requesting location by default, allows editing, and reports honestly', async () => {
    const getCurrentPosition = vi.fn();
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: { getCurrentPosition },
    });

    try {
      renderScreen();
      enterCode('482193');
      enterCode('482193');
      await waitFor(() => expect(areaIsOpen()).toBe(true), CRYPTO);

      press('vault-open-emergency');

      // Location opt-in is strictly OFF by default.
      expect(screen.getByTestId('sos-include-location')).not.toBeChecked();

      press('emergency-help');

      await waitFor(() => expect(screen.getByTestId('emergency-ready')).toBeVisible(), {
        timeout: 8_000,
      });

      // Geolocation must NOT have been requested when the user did not opt in.
      expect(getCurrentPosition).not.toHaveBeenCalled();

      // The screen prepares a message for review; it must never call it sent.
      expect(screen.getByTestId('emergency-ready')).toHaveTextContent('Review & share SOS message');
      expect(screen.getByTestId('emergency-ready')).toHaveTextContent('Not sent yet');
      expect(screen.queryByText('SOS SENT')).toBeNull();

      // User can review and edit the message before opening Messages.
      const editor = screen.getByTestId('emergency-message-input') as HTMLTextAreaElement;
      expect(editor.value).toContain('I need help');
      fireEvent.change(editor, { target: { value: 'Please call me right now, I am at the shop.' } });

      // The hand-off is a real SMS link carrying the edited message.
      const openMessages = screen.getByTestId('emergency-open-messages');
      expect(openMessages.getAttribute('href')).toBe(
        `sms:?body=${encodeURIComponent('Please call me right now, I am at the shop.')}`,
      );

      expect(screen.getByTestId('emergency-message')).not.toHaveTextContent('+263 000 000');

      await waitFor(
        () =>
          expect(screen.getByTestId('emergency-notice')).toHaveTextContent(
            'Location not included.',
          ),
        { timeout: 5_000 },
      );
      await waitFor(
        () =>
          expect(screen.getByTestId('emergency-last-alert')).toHaveTextContent('has not been sent'),
        { timeout: 5_000 },
      );

      // Opening the messaging app records the hand-off, still without claiming
      // that anything was transmitted.
      fireEvent.click(openMessages);
      await waitFor(
        () =>
          expect(screen.getByTestId('emergency-last-alert')).toHaveTextContent(
            'cannot confirm whether it was sent',
          ),
        { timeout: 5_000 },
      );

      press('emergency-reset');
      expect(screen.queryByTestId('emergency-ready')).toBeNull();
      expect(screen.queryByTestId('emergency-message')).toBeNull();
      expect(screen.getByTestId('emergency-help')).toBeEnabled();
    } finally {
      Reflect.deleteProperty(navigator, 'geolocation');
    }
  }, 20_000);

  it('manages encrypted trusted contacts and addresses SOS messages to the chosen contact', async () => {
    renderScreen();
    enterCode('482193');
    enterCode('482193');
    await waitFor(() => expect(areaIsOpen()).toBe(true), CRYPTO);

    press('vault-open-emergency');

    // Add a trusted contact inside the encrypted vault.
    press('contact-add');
    fireEvent.change(screen.getByTestId('contact-name'), { target: { value: 'Rudo' } });
    fireEvent.change(screen.getByTestId('contact-number'), { target: { value: '+263 77 123 4567' } });
    fireEvent.change(screen.getByTestId('contact-relationship'), { target: { value: 'Sister' } });
    fireEvent.click(screen.getByTestId('contact-primary'));
    press('contact-submit');

    await waitFor(() => expect(screen.getByTestId('contact-list')).toHaveTextContent('Rudo'));

    // Contact details are encrypted in localStorage — never stored in plaintext.
    const rawVault = window.localStorage.getItem(VAULT_STORAGE_KEY) ?? '';
    expect(rawVault).not.toBe('');
    expect(rawVault).not.toContain('Rudo');
    expect(rawVault).not.toContain('123 4567');
    expect(rawVault).not.toContain('771234567');

    // Prepare SOS: defaults to the saved primary contact and populates sms:<number>?body=
    press('emergency-help');
    await waitFor(() => expect(screen.getByTestId('emergency-ready')).toBeVisible(), {
      timeout: 8_000,
    });
    expect(screen.getByTestId('emergency-recipient-summary')).toHaveTextContent(
      'Rudo (+263 77 123 4567)',
    );
    expect(screen.getByTestId('emergency-open-messages').getAttribute('href')).toMatch(
      /^sms:\+263771234567\?body=/,
    );

    // Switching to manual recipient immediately drops the recipient number from sms:
    fireEvent.click(screen.getByTestId('sos-recipient-manual'));
    expect(screen.getByTestId('emergency-open-messages').getAttribute('href')).toMatch(
      /^sms:\?body=/,
    );

    // Locking clears decrypted contacts from the active UI; unlocking restores them.
    fireEvent.click(screen.getByTestId('private-area-lock'));
    await waitFor(() => expect(areaIsOpen()).toBe(false));
    expect(document.body.textContent ?? '').not.toContain('Rudo');
    expect(document.body.textContent ?? '').not.toContain('+263 77 123 4567');

    enterCode('482193');
    await waitFor(() => expect(areaIsOpen()).toBe(true), CRYPTO);
    press('vault-open-emergency');
    await waitFor(() => expect(screen.getByTestId('contact-list')).toHaveTextContent('Rudo'));

    // Edit and delete with confirmation.
    const contactRow = screen.getByTestId('contact-list').querySelector('li');
    const contactId = (contactRow?.getAttribute('data-testid') ?? '').replace('contact-', '');
    press(`contact-edit-${contactId}`);
    fireEvent.change(screen.getByTestId('contact-name'), { target: { value: 'Rudo M.' } });
    press('contact-submit');
    await waitFor(() => expect(screen.getByTestId('contact-list')).toHaveTextContent('Rudo M.'));

    press(`contact-remove-${contactId}`);
    press(`contact-remove-confirm-${contactId}`);
    await waitFor(() => expect(screen.getByTestId('contact-empty')).toBeVisible());
  }, 25_000);

  it('never exposes a hardcoded demonstration recipient or placeholder quick-dial numbers', async () => {
    renderScreen();
    enterCode('482193');
    enterCode('482193');
    await waitFor(() => expect(areaIsOpen()).toBe(true), CRYPTO);

    press('vault-open-emergency');
    expect(screen.queryByTestId('sos-demo-toggle')).toBeNull();
    expect(screen.queryByTestId('sos-demo-banner')).toBeNull();
    expect(screen.getByTestId('sos-no-contacts')).toBeVisible();
    expect(document.body.textContent ?? '').not.toContain('263776146416');
    expect(document.body.textContent ?? '').not.toContain('+263 000 000');

    press('emergency-help');
    await waitFor(() => expect(screen.getByTestId('emergency-ready')).toBeVisible(), {
      timeout: 8_000,
    });

    const smsLink = screen.getByTestId('emergency-open-messages');
    const href = smsLink.getAttribute('href') ?? '';
    expect(href).toContain('sms:?body=');
    expect(href).not.toContain('263776146416');
    expect(href).not.toContain('000000001');
  }, 20_000);

  it('records an abandoned alert rather than forgetting it', async () => {
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        // Never resolves, keeping the screen in preparing state until cancelled.
        getCurrentPosition: () => undefined,
      },
    });
    try {
      renderScreen();
      enterCode('482193');
      enterCode('482193');
      await waitFor(() => expect(areaIsOpen()).toBe(true), CRYPTO);

      press('vault-open-emergency');
      fireEvent.click(screen.getByTestId('sos-include-location'));
      press('emergency-help');
      expect(screen.getByTestId('emergency-reset')).toBeVisible();

      // Reset while preparing stops it before any hand-off was attempted.
      press('emergency-reset');
      expect(screen.queryByTestId('emergency-ready')).toBeNull();
      expect(screen.getByTestId('emergency-help')).toBeEnabled();

      await waitFor(
        () => expect(screen.getByTestId('emergency-notice')).toHaveTextContent('Nothing was sent.'),
        { timeout: 5_000 },
      );
      expect(screen.getByTestId('emergency-last-alert')).toHaveTextContent('Cancelled');
    } finally {
      Reflect.deleteProperty(navigator, 'geolocation');
    }
  }, 15_000);

  it('includes location when the user explicitly opts in, and degrades gracefully if permission is denied', async () => {
    renderScreen();
    enterCode('482193');
    enterCode('482193');
    await waitFor(() => expect(areaIsOpen()).toBe(true), CRYPTO);

    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (onSuccess: (position: GeolocationPosition) => void) =>
          onSuccess({
            coords: { latitude: -17.8251, longitude: 31.0492, accuracy: 12 },
          } as GeolocationPosition),
      },
    });
    try {
      press('vault-open-emergency');
      fireEvent.click(screen.getByTestId('sos-include-location'));
      press('emergency-help');

      await waitFor(() => expect(screen.getByTestId('emergency-ready')).toBeVisible(), {
        timeout: 8_000,
      });
      expect(screen.getByTestId('emergency-message')).toHaveTextContent('My location:');
      expect(screen.getByTestId('emergency-message')).toHaveTextContent('-17.82510, 31.04920');
      await waitFor(
        () =>
          expect(screen.getByTestId('emergency-notice')).toHaveTextContent(
            'Your position was added.',
          ),
        { timeout: 5_000 },
      );

      // Reset and test denied permission gracefully preparing message without coordinates.
      press('emergency-reset');
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition: (
            _onSuccess: unknown,
            onError: (err: GeolocationPositionError) => void,
          ) => onError({ code: 1, PERMISSION_DENIED: 1 } as GeolocationPositionError),
        },
      });
      press('emergency-help');
      await waitFor(() => expect(screen.getByTestId('emergency-ready')).toBeVisible(), {
        timeout: 8_000,
      });
      expect(screen.getByTestId('emergency-message')).not.toHaveTextContent('My location:');
      expect(screen.getByTestId('emergency-notice')).toHaveTextContent(
        'Your phone refused the request, so no position was added.',
      );
    } finally {
      Reflect.deleteProperty(navigator, 'geolocation');
    }
  }, 20_000);

  it('offers a copy fallback and records a message discarded before hand-off', async () => {
    renderScreen();
    enterCode('482193');
    enterCode('482193');
    await waitFor(() => expect(areaIsOpen()).toBe(true), CRYPTO);

    press('vault-open-emergency');
    press('emergency-help');
    await waitFor(() => expect(screen.getByTestId('emergency-ready')).toBeVisible(), {
      timeout: 8_000,
    });

    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
    try {
      press('emergency-copy');
      await waitFor(() =>
        expect(screen.getByTestId('emergency-copy-status')).toHaveTextContent('Message copied.'),
      );
    } finally {
      Reflect.deleteProperty(navigator, 'clipboard');
    }

    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
    });
    try {
      press('emergency-copy');
      await waitFor(() =>
        expect(screen.getByTestId('emergency-copy-status')).toHaveTextContent(
          'Could not copy automatically',
        ),
      );
    } finally {
      Reflect.deleteProperty(navigator, 'clipboard');
    }

    // Discarding a prepared message is recorded as cancelled, not as sent.
    press('emergency-reset');
    await waitFor(
      () => expect(screen.getByTestId('emergency-notice')).toHaveTextContent('Nothing was sent.'),
      { timeout: 5_000 },
    );
    expect(screen.getByTestId('emergency-last-alert')).toHaveTextContent('Cancelled');
  }, 25_000);

  it('locks and closes the whole area on Escape from a sub-screen', async () => {
    renderScreen();
    enterCode('482193');
    enterCode('482193');
    await waitFor(() => expect(areaIsOpen()).toBe(true), CRYPTO);

    press('vault-open-emergency');
    expect(screen.getByTestId('emergency-help')).toBeVisible();

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(areaIsOpen()).toBe(false));
    expect(screen.queryByTestId('vault-status')).toBeNull();
  });

  it('does not leak a previous screen content when switching views', async () => {
    renderScreen();
    enterCode('482193');
    enterCode('482193');
    await waitFor(() => expect(areaIsOpen()).toBe(true), CRYPTO);

    press('vault-open-settings');
    expect(screen.getByTestId('private-area-change-pin')).toBeVisible();
    expect(screen.queryByTestId('emergency-help')).toBeNull();

    press('vault-back');
    expect(screen.getByTestId('vault-open-emergency')).toBeVisible();
    expect(screen.queryByTestId('private-area-change-pin')).toBeNull();

    press('vault-open-emergency');
    expect(screen.getByTestId('emergency-help')).toBeVisible();
    expect(screen.queryByTestId('private-area-change-pin')).toBeNull();

    press('emergency-back');
    expect(screen.queryByTestId('emergency-help')).toBeNull();
    expect(screen.queryByTestId('private-area-change-pin')).toBeNull();
  });

  it('opens every destination on the menu and returns from it', async () => {
    renderScreen();
    enterCode('482193');
    enterCode('482193');
    await waitFor(() => expect(areaIsOpen()).toBe(true), CRYPTO);

    const destinations: readonly (readonly [string, string])[] = [
      ['vault-open-evidence', 'evidence-back'],
      ['vault-open-diary', 'diary-back'],
      ['vault-open-help', 'help-back'],
    ];

    for (const [card, back] of destinations) {
      press(card);

      expect(screen.getByTestId(back)).toBeVisible();
      expect(screen.queryByTestId('vault-open-emergency')).toBeNull();

      press(back);

      expect(screen.getByTestId('vault-open-emergency')).toBeVisible();
      expect(screen.queryByTestId(back)).toBeNull();
    }
  });

  it('locks the area from a destination screen', async () => {
    renderScreen();
    enterCode('482193');
    enterCode('482193');
    await waitFor(() => expect(areaIsOpen()).toBe(true), CRYPTO);

    press('vault-open-diary');
    expect(screen.getByTestId('diary-back')).toBeVisible();

    fireEvent.click(screen.getByTestId('private-area-lock'));
    await waitFor(() => expect(areaIsOpen()).toBe(false));
    expect(screen.queryByTestId('diary-back')).toBeNull();
  });
});

describe('private area - evidence vault', () => {
  /** Unlocks the area and opens the vault, the way a user reaches it. */
  async function openEvidenceVault(): Promise<void> {
    renderScreen();
    enterCode('482193');
    enterCode('482193');
    await waitFor(() => expect(areaIsOpen()).toBe(true), CRYPTO);
    press('vault-open-evidence');
  }

  function pickFile(file: File): void {
    fireEvent.change(screen.getByTestId('evidence-file-input'), { target: { files: [file] } });
  }

  /** The generated id of a file's tile, read back from the tile itself. */
  async function tileIdFor(name: string): Promise<string> {
    const label = await screen.findByText(name, {}, { timeout: 5_000 });
    const tile = label.closest('li');
    return (tile?.getAttribute('data-testid') ?? '').replace('evidence-item-', '');
  }

  it('says the shelf is empty until something is added', async () => {
    await openEvidenceVault();

    await waitFor(() => expect(screen.getByTestId('evidence-empty')).toBeVisible());
    expect(screen.getByTestId('evidence-count')).toHaveTextContent('0 items');
  });

  it('lays the shelf out as a grid that widens across breakpoints', async () => {
    await openEvidenceVault();

    pickFile(new File(['one'], 'One.png', { type: 'image/png' }));
    const id = await tileIdFor('One.png');

    const grid = screen.getByTestId(`evidence-item-${id}`).closest('ul');
    // Two columns on a phone, then three and four on larger screens.
    expect(grid).toHaveClass('grid');
    expect(grid).toHaveClass('grid-cols-2');
    expect(grid).toHaveClass('md:grid-cols-3');
    expect(grid).toHaveClass('lg:grid-cols-4');
  });

  it('opens a file full-screen and revokes what it made when it closes or locks', async () => {
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL');
    await openEvidenceVault();

    pickFile(new File(['a png in name only'], 'Photo.png', { type: 'image/png' }));
    const id = await tileIdFor('Photo.png');

    press(`evidence-view-${id}`);
    const viewerImage = await screen.findByTestId('evidence-viewer-image');
    const viewerUrl = viewerImage.getAttribute('src') ?? '';
    expect(viewerUrl).toMatch(/^blob:/);

    // Saving the file uses the same decrypted URL the viewer is showing.
    expect(screen.getByTestId('evidence-viewer-download')).toHaveAttribute(
      'download',
      'Photo.png',
    );

    press('evidence-viewer-close');
    await waitFor(() => expect(screen.queryByTestId('evidence-viewer')).toBeNull());
    expect(revokeSpy).toHaveBeenCalledWith(viewerUrl);

    // Reopen and lock via Escape: the open viewer URL must also be revoked on lock.
    press(`evidence-view-${id}`);
    const secondUrl = (await screen.findByTestId('evidence-viewer-image')).getAttribute('src') ?? '';
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(areaIsOpen()).toBe(false));
    expect(revokeSpy).toHaveBeenCalledWith(secondUrl);
  });

  it('keeps a picked file on the shelf after the area is closed and reopened', async () => {
    await openEvidenceVault();

    const file = new File(['a png in name only'], 'Statement.png', { type: 'image/png' });
    pickFile(file);

    // Newest first, so the file just added is where the eye already is.
    const id = await tileIdFor('Statement.png');
    expect(screen.getByTestId('evidence-count')).toHaveTextContent('1 item');
    expect(
      within(screen.getByTestId(`evidence-item-${id}`)).getByText(`Image · ${file.size} B`),
    ).toBeVisible();

    // Locking drops the vault key, so reopening has to read the file back.
    fireEvent.click(screen.getByTestId('private-area-lock'));
    await waitFor(() => expect(areaIsOpen()).toBe(false));

    enterCode('482193');
    await waitFor(() => expect(areaIsOpen()).toBe(true), CRYPTO);
    press('vault-open-evidence');

    await waitFor(() => expect(screen.getByTestId('evidence-count')).toHaveTextContent('1 item'));
    expect(screen.getByText('Statement.png')).toBeVisible();
  });

  it('shows an image from its own decrypted bytes', async () => {
    await openEvidenceVault();

    pickFile(new File(['fake image bytes'], 'Photo.png', { type: 'image/png' }));

    const id = await tileIdFor('Photo.png');
    const thumbnail = await screen.findByTestId(`evidence-thumb-${id}`);
    expect(thumbnail.getAttribute('src')).toMatch(/^blob:/);
  });

  it('describes a document by type and size, and says where files are kept', async () => {
    await openEvidenceVault();

    pickFile(new File(['report'], 'Report.pdf', { type: 'application/pdf' }));

    const id = await tileIdFor('Report.pdf');
    const tile = screen.getByTestId(`evidence-item-${id}`);
    expect(within(tile).getByText('Document · 6 B')).toBeVisible();
    // Only pictures can be shown as themselves; a document keeps its icon.
    expect(within(tile).queryByTestId(`evidence-thumb-${id}`)).toBeNull();
    expect(
      screen.getByText('Files are stored locally on this device. They do not leave your phone.'),
    ).toBeVisible();
  });

  it('removes a file only after a second confirmation, and it stays gone', async () => {
    await openEvidenceVault();

    pickFile(new File(['evidence'], 'Clip.mp4', { type: 'video/mp4' }));
    const id = await tileIdFor('Clip.mp4');

    // The first tap asks. Evidence is never deleted by a mis-hit.
    press(`evidence-remove-${id}`);
    expect(screen.getByTestId(`evidence-item-${id}`)).toBeVisible();
    expect(screen.getByTestId(`evidence-remove-confirm-${id}`)).toBeVisible();

    // Keeping it puts the tile back exactly as it was.
    press(`evidence-remove-cancel-${id}`);
    expect(screen.queryByTestId(`evidence-remove-confirm-${id}`)).toBeNull();
    expect(screen.getByTestId(`evidence-item-${id}`)).toBeVisible();

    // The second tap erases it, and only it.
    press(`evidence-remove-${id}`);
    press(`evidence-remove-confirm-${id}`);
    await waitFor(() => expect(screen.queryByTestId(`evidence-item-${id}`)).toBeNull());
    expect(screen.getByTestId('evidence-empty')).toBeVisible();

    // The bytes went with the record, so reopening the vault shows nothing.
    fireEvent.click(screen.getByTestId('private-area-lock'));
    await waitFor(() => expect(areaIsOpen()).toBe(false));

    enterCode('482193');
    await waitFor(() => expect(areaIsOpen()).toBe(true), CRYPTO);
    press('vault-open-evidence');

    await waitFor(() => expect(screen.getByTestId('evidence-empty')).toBeVisible());
    expect(screen.getByTestId('evidence-count')).toHaveTextContent('0 items');
  });
});

describe('private area - diary', () => {
  beforeEach(() => {
    // jsdom has no real dialog. Every test that cares says what the answer was.
    vi.spyOn(window, 'confirm').mockReturnValue(false);
  });

  /** Unlocks the area and opens the diary, the way a user reaches it. */
  async function openDiary(): Promise<void> {
    renderScreen();
    enterCode('482193');
    enterCode('482193');
    await waitFor(() => expect(areaIsOpen()).toBe(true), CRYPTO);
    press('vault-open-diary');
  }

  /** Unlocks an area that is already enrolled and opens the diary again. */
  async function reopenDiary(): Promise<void> {
    enterCode('482193');
    await waitFor(() => expect(areaIsOpen()).toBe(true), CRYPTO);
    press('vault-open-diary');
  }

  function write(text: string): void {
    fireEvent.change(screen.getByTestId('diary-textarea'), { target: { value: text } });
  }

  /** Writes an entry through the editor and returns the id of its card. */
  async function writeEntry(text: string): Promise<string> {
    press('diary-new-entry');
    write(text);
    fireEvent.click(screen.getByTestId('diary-editor-save'));

    // `diary-entry-time-…` also starts with `diary-entry-`, so it is excluded.
    const card = await screen.findByTestId(/^diary-entry-(?!time-)/, {}, { timeout: 5_000 });
    expect(card).toHaveTextContent(text.split('\n')[0] ?? '');
    return (card.getAttribute('data-testid') ?? '').replace('diary-entry-', '');
  }

  it('says the diary is empty until something is written', async () => {
    await openDiary();

    // The list is read from storage, so the empty shelf arrives with the read.
    expect(await screen.findByTestId('diary-empty')).toHaveTextContent(
      'Your diary is empty. Tap + to write your first entry.',
    );
    expect(screen.getByTestId('diary-count')).toHaveTextContent('0 entries');
  });

  it('writes an entry, lists it with its moment, and keeps it across a close', async () => {
    await openDiary();

    const id = await writeEntry('He was waiting by the gate\n\nI did not open it. I kept walking.');

    expect(screen.getByTestId('diary-count')).toHaveTextContent('1 entry');
    expect(screen.queryByTestId('diary-empty')).toBeNull();
    const card = screen.getByTestId(`diary-entry-${id}`);
    expect(within(card).getByText('He was waiting by the gate')).toBeVisible();
    expect(within(card).getByText(/I did not open it/)).toBeVisible();
    expect(within(card).getByTestId(/^diary-entry-time-/)).toHaveTextContent(
      /^(Today|Yesterday|\d{1,2} [A-Z][a-z]{2}), \d{1,2}:\d{2} (AM|PM)$/,
    );
    expect(within(card).getByText('Encrypted')).toBeVisible();

    // Locking drops the vault key, so reopening has to read the entry back.
    fireEvent.click(screen.getByTestId('private-area-lock'));
    await waitFor(() => expect(areaIsOpen()).toBe(false));

    await reopenDiary();

    await waitFor(() => expect(screen.getByTestId('diary-count')).toHaveTextContent('1 entry'));
    expect(screen.getByText('He was waiting by the gate')).toBeVisible();
    expect(
      screen.getByText('Diary entries are encrypted on this device before saving.'),
    ).toBeVisible();
  });

  it('opens a saved entry read-only and edits it only when asked', async () => {
    await openDiary();
    const id = await writeEntry('He was waiting by the gate\n\nI did not open it.');

    press(`diary-entry-${id}`);

    // Reading is not editing: the whole entry is shown, with no cursor in it.
    const reading = screen.getByTestId('diary-view-text');
    expect(reading).toHaveTextContent('He was waiting by the gate');
    expect(reading).toHaveTextContent('I did not open it.');
    expect(screen.queryByTestId('diary-textarea')).toBeNull();
    expect(screen.queryByTestId('diary-editor-save')).toBeNull();

    press('diary-entry-edit');
    expect(screen.getByTestId('diary-textarea')).toHaveValue(
      'He was waiting by the gate\n\nI did not open it.',
    );

    write('He was waiting by the gate again, at six');
    fireEvent.click(screen.getByTestId('diary-editor-save'));

    await waitFor(() =>
      expect(screen.getByTestId(`diary-entry-${id}`)).toHaveTextContent(
        'He was waiting by the gate again, at six',
      ),
    );
    expect(screen.getByTestId('diary-count')).toHaveTextContent('1 entry');
  });

  it('deletes an entry only after a second confirmation, and it stays gone', async () => {
    await openDiary();
    const id = await writeEntry('Went to the clinic');

    press(`diary-entry-${id}`);
    press('diary-entry-edit');
    fireEvent.click(screen.getByTestId('diary-editor-delete'));

    // The first tap asks. A diary is never erased by a mis-hit.
    expect(screen.getByTestId('diary-editor-delete-question')).toBeVisible();

    fireEvent.click(screen.getByTestId('diary-editor-delete-cancel'));
    expect(screen.getByTestId('diary-textarea')).toHaveValue('Went to the clinic');

    fireEvent.click(screen.getByTestId('diary-editor-delete'));
    fireEvent.click(screen.getByTestId('diary-editor-delete-confirm'));

    await waitFor(() => expect(screen.queryByTestId(`diary-entry-${id}`)).toBeNull());
    await waitFor(() => expect(screen.getByTestId('diary-count')).toHaveTextContent('0 entries'));
    expect(screen.getByTestId('diary-empty')).toBeVisible();

    fireEvent.click(screen.getByTestId('private-area-lock'));
    await waitFor(() => expect(areaIsOpen()).toBe(false));

    await reopenDiary();

    await waitFor(() => expect(screen.getByTestId('diary-empty')).toBeVisible());
    expect(screen.getByTestId('diary-count')).toHaveTextContent('0 entries');
  });

  // This case drives the real 3s autosave tick, so it needs a budget longer
  // than the waits inside it; the default 5s is shorter than its own inner
  // waitFor and made it flaky under parallel load.
  it('leaves Escape as the panic exit while an entry is being written', async () => {
    const confirm = vi.mocked(window.confirm);
    await openDiary();

    press('diary-new-entry');
    write('I got as far as');

    // The editor keeps what is being written as it is written, on its own tick.
    await waitFor(() => expect(window.localStorage.getItem(DIARY_DRAFT_STORAGE_KEY)).not.toBeNull(), {
      timeout: 6_000,
    });

    // A keystroke hides everything, exactly as it does everywhere else in the
    // area: no question stands between the user and the lock.
    fireEvent.keyDown(document, { key: 'Escape' });

    await waitFor(() => expect(areaIsOpen()).toBe(false));
    expect(confirm).not.toHaveBeenCalled();

    // What was being written is offered back the next time an entry is started.
    confirm.mockReturnValue(true);
    await reopenDiary();
    press('diary-new-entry');

    await waitFor(
      () => expect(screen.getByTestId('diary-textarea')).toHaveValue('I got as far as'),
      { timeout: 5_000 },
    );
    expect(confirm).toHaveBeenCalledWith(
      'You have an unsaved draft. Would you like to restore it?',
    );

    fireEvent.click(screen.getByTestId('diary-editor-save'));
    await waitFor(() => expect(screen.getByTestId('diary-count')).toHaveTextContent('1 entry'));
  }, 20_000);
});

describe('private area - help centres', () => {
  it('opens the directory from the menu, distinguishing verified lines from pending ones', async () => {
    renderScreen();
    enterCode('482193');
    enterCode('482193');
    await waitFor(() => expect(areaIsOpen()).toBe(true), CRYPTO);

    press('vault-open-help');

    // The directory is already on the device; nothing has to be fetched.
    for (const centre of HELP_CENTRES) {
      expect(screen.getByTestId(`help-centre-${centre.id}`)).toBeVisible();
      if (centre.verified && centre.number !== null) {
        expect(screen.getByTestId(`help-call-${centre.id}`)).toHaveAttribute(
          'href',
          expect.stringMatching(/^tel:\+?\d+$/),
        );
      } else {
        expect(screen.getByTestId(`help-unverified-${centre.id}`)).toBeVisible();
        expect(screen.queryByTestId(`help-call-${centre.id}`)).toBeNull();
      }
    }
    expect(screen.getByTestId('help-find-nearby')).toBeVisible();
    expect(document.body.innerHTML).not.toContain('geo:0,0');

    press('help-back');
    expect(screen.getByTestId('vault-open-emergency')).toBeVisible();
  });
});

describe('private area - AI support guide', () => {
  it('stays hidden from the public calculator, requires consent, and clears state on lock', async () => {
    renderScreen();
    expect(document.body.textContent ?? '').not.toMatch(/CAIMEx|Support Guide/i);

    enterCode('482193');
    enterCode('482193');
    await waitFor(() => expect(areaIsOpen()).toBe(true), CRYPTO);

    press('vault-open-assistant');
    expect(screen.getByTestId('assistant-consent-card')).toBeVisible();
    expect(screen.getByTestId('assistant-consent-accept')).toBeDisabled();

    // User can jump directly to the offline Help Centres directory without consenting to AI.
    press('assistant-open-help');
    expect(screen.getByTestId('help-list')).toBeVisible();

    // Return to Support Guide via private-area nav, accept consent, then lock.
    press('vault-nav-assistant');
    fireEvent.click(screen.getByTestId('assistant-consent-checkbox'));
    fireEvent.click(screen.getByTestId('assistant-consent-accept'));
    expect(screen.getByTestId('assistant-form')).toBeVisible();

    fireEvent.click(screen.getByTestId('private-area-lock'));
    await waitFor(() => expect(areaIsOpen()).toBe(false));
    expect(document.body.textContent ?? '').not.toMatch(/CAIMEx|Support Guide/i);

    // Reopening requires fresh consent because nothing was stored.
    enterCode('482193');
    await waitFor(() => expect(areaIsOpen()).toBe(true), CRYPTO);
    press('vault-open-assistant');
    expect(screen.getByTestId('assistant-consent-card')).toBeVisible();
  });
});