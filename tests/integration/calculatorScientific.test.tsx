import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CalculatorScreen } from '@/components/calculator/CalculatorScreen';
import { SettingsProvider } from '@/features/settings/SettingsContext';
import { SETTINGS_STORAGE_KEY } from '@/features/settings/types';

/**
 * The scientific calculator as the user meets it.
 *
 * Every button is pressed the way a finger would press it, so these tests
 * cover the whole path: the toggle, the key, the model and the display.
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

function openScientificPad(): void {
  fireEvent.click(screen.getByTestId('toggle-scientific'));
}

describe('the scientific pad', () => {
  it('is hidden until it is asked for', () => {
    renderCalculator();

    expect(screen.queryByTestId('scientific-sin')).toBeNull();
    expect(screen.queryByTestId('toggle-second')).toBeNull();

    openScientificPad();

    expect(screen.getByTestId('scientific-sin')).toBeInTheDocument();
    expect(screen.getByTestId('toggle-second')).toBeInTheDocument();
    expect(screen.getByTestId('toggle-angle-mode')).toBeInTheDocument();
  });

  it('keeps the basic keypad in place underneath', () => {
    renderCalculator();
    openScientificPad();

    expect(screen.getByTestId('digit-7')).toBeInTheDocument();
    expect(screen.getByTestId('operator-+')).toBeInTheDocument();
  });

  it('can be closed again', () => {
    renderCalculator();
    openScientificPad();
    openScientificPad();

    expect(screen.queryByTestId('scientific-sin')).toBeNull();
  });
});

describe('calculating with the scientific pad', () => {
  it('evaluates the example from the brief', () => {
    renderCalculator();
    openScientificPad();

    press(
      'scientific-sin',
      'digit-3',
      'digit-0',
      'operator-+',
      'digit-2',
      'scientific-power',
      'digit-2',
      'equals',
    );

    expect(displayText()).toBe('4.5');
  });

  it('closes the bracket of a function when the user carries on', () => {
    renderCalculator();
    openScientificPad();

    press('scientific-sin', 'digit-3', 'digit-0', 'operator-+', 'digit-2', 'equals');

    // The bracket is closed for the user, so the addition happens outside the
    // sine rather than inside it.
    expect(displayText()).toBe('2.5');
  });

  it('reads angles in degrees by default', () => {
    renderCalculator();
    openScientificPad();

    press('scientific-sin', 'digit-3', 'digit-0', 'equals');

    expect(displayText()).toBe('0.5');
  });

  it('reads angles in radians once the user asks for it', () => {
    renderCalculator();
    openScientificPad();

    fireEvent.click(screen.getByTestId('toggle-angle-mode'));
    press('scientific-sin', 'digit-3', 'digit-0', 'equals');

    // sin(30 rad) is a different number, and the display must not pretend
    // otherwise.
    expect(displayText()).toBe('-0.988031624093');
  });

  it('swaps the functions for their inverses on the second layer', () => {
    renderCalculator();
    openScientificPad();

    expect(screen.getByTestId('scientific-sin').textContent).toBe('sin');

    fireEvent.click(screen.getByTestId('toggle-second'));

    expect(screen.getByTestId('scientific-sin').textContent).toBe('sin⁻¹');

    press('scientific-sin', 'digit-0', 'decimal', 'digit-5', 'equals');
    expect(displayText()).toBe('30');
  });

  it('keeps the square and the cube out of the first layer', () => {
    renderCalculator();
    openScientificPad();

    press('digit-9', 'scientific-square', 'equals');
    expect(displayText()).toBe('81');
  });

  it('reports an angle that has no answer', () => {
    renderCalculator();
    openScientificPad();

    press('scientific-tan', 'digit-9', 'digit-0', 'equals');

    expect(screen.getByRole('alert')).toHaveTextContent('Tangent is not defined at that angle.');
  });

  it('keeps the angle unit the user chose', async () => {
    renderCalculator();
    openScientificPad();

    fireEvent.click(screen.getByTestId('toggle-angle-mode'));

    await waitFor(() => {
      const saved: unknown = JSON.parse(window.localStorage.getItem(SETTINGS_STORAGE_KEY) ?? 'null');
      expect(saved).toMatchObject({ angleMode: 'rad' });
    });
  });

  it('records a scientific calculation in the history', async () => {
    renderCalculator();
    openScientificPad();

    press('scientific-sin', 'digit-3', 'digit-0', 'equals');

    const list = await screen.findByTestId('history-list');
    expect(list).toHaveTextContent('sin(30)');
    expect(list).toHaveTextContent('0.5');
  });
});
