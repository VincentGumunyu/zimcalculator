import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CalculatorScreen } from '@/components/calculator/CalculatorScreen';
import { HISTORY_STORAGE_KEY } from '@/features/calculator/history';
import { SettingsProvider } from '@/features/settings/SettingsContext';
import { SETTINGS_STORAGE_KEY } from '@/features/settings/types';
import { THEME_ATTRIBUTE } from '@/features/settings/theme';
import type { CalculatorHistoryEntry } from '@/types';

/**
 * Renders the public calculator exactly as the application shell does.
 * These tests press the same buttons a user presses rather than calling the
 * model directly, so they cover the wiring between the UI and the pure model.
 */
function renderCalculator(): void {
  render(
    <SettingsProvider>
      <CalculatorScreen />
    </SettingsProvider>,
  );
}

function displayText(): string {
  return screen.getByTestId('calculator-display').textContent ?? '';
}

function press(...ids: readonly string[]): void {
  for (const id of ids) {
    fireEvent.click(screen.getByTestId(id));
  }
}

function storedHistory(): CalculatorHistoryEntry[] {
  const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
  return raw === null ? [] : (JSON.parse(raw) as CalculatorHistoryEntry[]);
}

/**
 * Makes every storage access throw, the way Safari private browsing and
 * blocked third-party storage behave. Returns the undo, so the test can put the
 * real storage back before the shared cleanup runs.
 */
function blockLocalStorage(): () => void {
  const original = Object.getOwnPropertyDescriptor(window, 'localStorage');
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    get() {
      throw new Error('SecurityError: storage is disabled');
    },
  });

  return () => {
    if (original === undefined) {
      Reflect.deleteProperty(window, 'localStorage');
      return;
    }
    Object.defineProperty(window, 'localStorage', original);
  };
}

describe('calculator screen', () => {
  it('opens on zero', () => {
    renderCalculator();
    expect(displayText()).toBe('0');
  });

  it('shows digit grouping as the user types', () => {
    renderCalculator();
    press('digit-1', 'digit-2', 'digit-3', 'digit-4');
    expect(displayText()).toBe('1,234');
  });

  it('fixes the number pad arithmetic mistake: 2+3×4 is 14', () => {
    renderCalculator();
    press('digit-2', 'operator-+', 'digit-3', 'operator-×', 'digit-4', 'equals');
    expect(displayText()).toBe('14');
  });

  it('applies the relative percentage rule', () => {
    renderCalculator();
    press('digit-2', 'digit-0', 'digit-0', 'operator-+', 'digit-1', 'digit-0', 'percent', 'equals');
    expect(displayText()).toBe('220');
  });

  it('reports division by zero in plain language instead of failing', () => {
    renderCalculator();
    press('digit-9', 'operator-÷', 'digit-0', 'equals');

    // The display keeps the offending expression so the user can see what went
    // wrong, and the alert explains it in words.
    expect(displayText()).toBe('9÷0');
    expect(screen.getByRole('alert')).toHaveTextContent('Cannot divide by zero.');
  });

  it('recovers from an error when the next digit is entered', () => {
    renderCalculator();
    press('digit-9', 'operator-÷', 'digit-0', 'equals');
    press('digit-7');

    expect(displayText()).toBe('7');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('records a finished calculation in history and in storage', async () => {
    renderCalculator();
    press('digit-7', 'operator-+', 'digit-3', 'equals');

    const list = await screen.findByTestId('history-list');
    expect(list).toHaveTextContent('7+3');
    expect(within(list).getByText('10')).toBeInTheDocument();

    await waitFor(() => {
      expect(storedHistory()).toHaveLength(1);
    });
    expect(storedHistory()[0]).toMatchObject({ expression: '7+3', result: '10', value: '10' });
  });

  it('does not add an entry when the user is still typing', async () => {
    renderCalculator();
    press('digit-2', 'operator-+');

    await Promise.resolve();
    expect(screen.queryByTestId('history-list')).toBeNull();
    expect(storedHistory()).toEqual([]);
  });

  it('recalls a past result so the user can carry on from it', async () => {
    renderCalculator();
    press('digit-7', 'operator-+', 'digit-3', 'equals');

    const list = await screen.findByTestId('history-list');
    fireEvent.click(within(list).getAllByRole('button')[0] as HTMLElement);

    expect(displayText()).toBe('10');

    press('operator-×', 'digit-2', 'equals');
    expect(displayText()).toBe('20');
  });

  it('clears history only after the user confirms', async () => {
    renderCalculator();
    press('digit-6', 'operator-+', 'digit-6', 'equals');

    const list = await screen.findByTestId('history-list');
    expect(within(list).getAllByRole('button')).toHaveLength(1);

    fireEvent.click(screen.getByTestId('history-clear'));
    fireEvent.click(screen.getByRole('button', { name: 'Clear history' }));

    await waitFor(() => {
      expect(screen.queryByTestId('history-list')).toBeNull();
    });
    expect(storedHistory()).toEqual([]);
    expect(screen.getAllByText(/No calculations yet/).length).toBeGreaterThan(0);
  });
});

describe('panels, settings and honest failure', () => {
  it('suspends the keypad while a panel owns the screen', async () => {
    renderCalculator();
    fireEvent.click(screen.getByTestId('open-history'));

    expect(await screen.findByRole('dialog', { name: 'History' })).toBeInTheDocument();
    expect(screen.getByTestId('digit-5')).toBeDisabled();
    expect(displayText()).toBe('0');
  });

  it('closes a panel with Escape instead of clearing the sum', async () => {
    renderCalculator();
    press('digit-5');

    fireEvent.click(screen.getByTestId('open-settings'));
    const dialog = await screen.findByRole('dialog', { name: 'Settings' });

    // Escape belongs to the panel. If the calculator's own key handler saw it
    // too, the half-typed number would be wiped on the way out.
    fireEvent.keyDown(dialog, { key: 'Escape' });

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(displayText()).toBe('5');
  });

  it('applies and saves the theme the user picks', async () => {
    renderCalculator();
    fireEvent.click(screen.getByTestId('open-settings'));

    const dialog = await screen.findByRole('dialog', { name: 'Settings' });
    fireEvent.click(within(dialog).getByRole('radio', { name: /Dark/ }));

    await waitFor(() => {
      expect(document.documentElement.getAttribute(THEME_ATTRIBUTE)).toBe('dark');
    });

    const saved: unknown = JSON.parse(window.localStorage.getItem(SETTINGS_STORAGE_KEY) ?? 'null');
    expect(saved).toMatchObject({ theme: 'dark' });
  });

  it('tells the user honestly when the browser refuses to save anything', async () => {
    const restoreStorage = blockLocalStorage();
    try {
      renderCalculator();

      // History says so in place, rather than silently losing entries later.
      expect(screen.getByText(/not saving data/i)).toBeInTheDocument();

      fireEvent.click(screen.getByTestId('open-settings'));
      const dialog = await screen.findByRole('dialog', { name: 'Settings' });
      expect(within(dialog).getByText(/blocking local storage/i)).toBeInTheDocument();
    } finally {
      restoreStorage();
    }
  });
});
