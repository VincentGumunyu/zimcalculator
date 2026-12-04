import { expect, test, type Page } from '@playwright/test';

/**
 * Browser-level happy path for the public calculator.
 *
 * These tests exist to catch the failures that unit tests cannot see: a page
 * that fails to hydrate, storage that does not survive a reload in a real
 * browser, and a private area that has accidentally become discoverable from the
 * public screen. They run against both the phone and desktop projects.
 */

test.describe('public calculator', () => {
  test('serves a health endpoint the platform can probe', async ({ request }) => {
    const response = await request.get('/api/health');

    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toContain('no-store');
    expect(await response.json()).toEqual({
      status: 'ok',
      service: 'zimcalculator',
      schemaVersion: 1,
    });
  });

  test('adds up and records the calculation', async ({ page }) => {
    await page.goto('/');

    await expect(page.getByRole('heading', { name: 'zimCalculator' })).toBeVisible();
    await expect(page.getByTestId('calculator-display')).toHaveText('0');

    await page.getByTestId('digit-7').click();
    await page.getByTestId('operator-+').click();
    await page.getByTestId('digit-3').click();
    await page.getByTestId('equals').click();

    await expect(page.getByTestId('calculator-display')).toHaveText('10');

    // The history sheet has to be opened, because on a phone it is the only
    // history surface and the desktop list is hidden at that width.
    await page.getByTestId('open-history').click();
    const sheet = page.getByRole('dialog', { name: 'History' });
    await expect(sheet.getByTestId('history-list')).toContainText('7+3');
    await expect(sheet.getByTestId('history-list')).toContainText('10');
  });

  test('keeps history after a reload', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('digit-4').click();
    await page.getByTestId('operator-×').click();
    await page.getByTestId('digit-5').click();
    await page.getByTestId('equals').click();
    await expect(page.getByTestId('calculator-display')).toHaveText('20');

    await page.reload();

    await expect(page.getByTestId('calculator-display')).toHaveText('0');
    await page.getByTestId('open-history').click();
    await expect(page.getByRole('dialog', { name: 'History' })).toContainText('4×5');
  });

  test('accepts input from a physical keyboard', async ({ page }) => {
    await page.goto('/');

    for (const key of ['9', '*', '8', 'Enter']) {
      await page.keyboard.press(key);
    }

    await expect(page.getByTestId('calculator-display')).toHaveText('72');

    await page.keyboard.press('Escape');
    await expect(page.getByTestId('calculator-display')).toHaveText('0');
  });

  test('offers a scientific pad when it is asked for', async ({ page }) => {
    await page.goto('/');

    // The pad is not in the way until the user wants it.
    await expect(page.getByTestId('scientific-sin')).toHaveCount(0);

    await page.getByTestId('toggle-scientific').click();
    await expect(page.getByTestId('scientific-sin')).toBeVisible();

    await page.getByTestId('scientific-sin').click();
    await page.getByTestId('digit-3').click();
    await page.getByTestId('digit-0').click();
    await page.getByTestId('operator-+').click();
    await page.getByTestId('digit-2').click();
    await page.getByTestId('scientific-power').click();
    await page.getByTestId('digit-2').click();
    await page.getByTestId('equals').click();

    await expect(page.getByTestId('calculator-display')).toHaveText('4.5');
  });

  test('remembers the chosen theme after a reload', async ({ page }) => {
    await page.goto('/');

    await page.getByTestId('open-settings').click();
    const panel = page.getByRole('dialog', { name: 'Settings' });
    await panel.getByRole('radio', { name: /Dark/ }).check();

    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  });

  test('says nothing about the private area on the public screen', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('calculator-display')).toBeVisible();

    // The pilot depends on the safety area being unremarkable, so the public
    // screen must not hint at it.
    const body = page.locator('body');
    await expect(body).not.toContainText(/private area/i);
    await expect(body).not.toContainText(/\bPIN\b/);
    await expect(body).not.toContainText(/\b(safety|coercion|safeguard)\b/i);
    await expect(page.getByRole('button', { name: /private|safety|unlock/i })).toHaveCount(0);
  });
});

test.describe('private area', () => {
  /**
   * Key derivation is deliberately slow, so any step that has to open the area
   * is given more room than the default expectation timeout.
   */
  const OPENING = { timeout: 15_000 };

  /** Types a number on the keypad and finishes it, the way the gesture is made. */
  async function enterCode(page: Page, code: string): Promise<void> {
    for (const digit of code) {
      await page.getByTestId(`digit-${digit}`).click();
    }
    await page.getByTestId('equals').click();
  }

  test('leaves a guess looking like an ordinary calculation', async ({ page }) => {
    await page.goto('/');

    await enterCode(page, '1234');

    await expect(page.getByTestId('calculator-display')).toHaveText('1,234');
    await expect(page.getByTestId('private-area')).toHaveCount(0);
    // Nothing opened, and the address never changed.
    await expect(page).toHaveURL(/\/$/);
  });

  test('opens when the same 6-digit code is entered twice, then with a single entry', async ({ page }) => {
    await page.goto('/');

    await enterCode(page, '482193');
    await expect(page.getByTestId('private-area')).toHaveCount(0);

    await enterCode(page, '482193');
    await expect(page.getByTestId('private-area')).toBeVisible(OPENING);

    // Unlocking changes no address and leaves the code off the screen.
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId('calculator-display')).toHaveText('0');

    await page.getByTestId('private-area-lock').click();
    await expect(page.getByTestId('private-area')).toHaveCount(0);

    await enterCode(page, '482193');
    await expect(page.getByTestId('private-area')).toBeVisible(OPENING);

    // A reload is the same as walking away: the door is closed again.
    await page.reload();
    await expect(page.getByTestId('private-area')).toHaveCount(0);
    await expect(page.getByTestId('calculator-display')).toHaveText('0');
  });

  test('manages trusted contacts and prepares an editable SOS message without auto-sending', async ({
    page,
  }) => {
    await page.goto('/');
    await enterCode(page, '482193');
    await enterCode(page, '482193');
    await expect(page.getByTestId('private-area')).toBeVisible(OPENING);

    await page.getByTestId('vault-open-emergency').click();
    // Location is not forced before preparing an SOS.
    await expect(page.getByTestId('sos-include-location')).toHaveCount(0);

    await page.getByTestId('sos-change-contact').click();
    await page.getByTestId('contact-add').click();
    await page.getByTestId('contact-name').fill('Rudo');
    await page.getByTestId('contact-number').fill('+263 77 123 4567');
    await page.getByTestId('contact-relationship').fill('Sister');
    await page.getByTestId('contact-primary').check();
    await page.getByTestId('contact-submit').click();

    await expect(page.getByTestId('contact-list')).toContainText('Rudo');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('sos-selected-recipient')).toContainText('Rudo');

    await page.getByTestId('emergency-help').click();
    await expect(page.getByTestId('emergency-ready')).toBeVisible();
    await expect(page.getByTestId('emergency-ready')).toContainText('Not sent yet');
    await expect(page.getByTestId('sos-include-location')).not.toBeChecked();

    await page.getByTestId('emergency-message-input').fill('Need help, please call me.');
    await expect(page.getByTestId('emergency-open-messages')).toHaveAttribute(
      'href',
      `sms:+263771234567?body=${encodeURIComponent('Need help, please call me.')}`,
    );

    // Private-area navigation switches cleanly without leaving URL traces.
    await page.getByTestId('vault-nav-diary').click();
    await expect(page.getByTestId('diary-new-entry')).toBeVisible();
    await expect(page).toHaveURL(/\/$/);

    // Help Centres shows verified Zimbabwe services, withholds pending links,
    // and never exposes private trusted contacts.
    await page.getByTestId('vault-nav-help').click();
    await expect(page.getByTestId('help-list')).toBeVisible();
    await expect(page.getByTestId('help-status-musasa')).toHaveText('Verified');
    await expect(page.getByTestId('help-call-childline')).toHaveAttribute('href', 'tel:116');
    await expect(page.getByTestId('help-status-national-gbv-call-centre')).toHaveText(
      'Pending verification',
    );
    await expect(page.getByTestId('help-call-national-gbv-call-centre')).toHaveCount(0);
    await expect(page.getByTestId('help-list')).not.toContainText('Rudo');

    await page.getByTestId('help-filter-verified').click();
    await expect(page.getByTestId('help-centre-national-gbv-call-centre')).toHaveCount(0);
    await expect(page.getByTestId('help-centre-musasa')).toBeVisible();
    await expect(page.locator('body')).not.toContainText('geo:0,0');

    // Manual police-station search works without GPS or fake coordinates.
    await page.getByTestId('help-toggle-manual-search').click();
    await page.getByTestId('help-manual-area').fill('Harare');
    await expect(page.getByTestId('help-manual-search-link')).toHaveAttribute(
      'href',
      'https://www.google.com/maps/search/?api=1&query=police+station+Harare+Zimbabwe',
    );
    await expect(page).toHaveURL(/\/$/);

    // Support Guide (AI) clearly identifies CAIMEx, reports unavailable when unconfigured/unapproved,
    // disables input, and keeps local Help Centres accessible without fake AI replies.
    await page.getByTestId('vault-nav-assistant').click();
    await expect(page.getByTestId('assistant-provider-disclosure')).toContainText(/AI provider:\s*CAIMEx/i);
    await expect(page.getByTestId('assistant-unavailable-banner')).toBeVisible();
    await expect(page.getByTestId('assistant-input')).toBeDisabled();
    await expect(page.getByTestId('assistant-submit')).toBeDisabled();
    await page.getByTestId('assistant-unavailable-help-btn').click();
    await expect(page.getByTestId('help-list')).toBeVisible();

    // Evidence upload, preview, and permanent deletion of all vault data work end-to-end.
    await page.getByTestId('vault-nav-evidence').click();
    await page.getByTestId('evidence-file-input').setInputFiles({
      name: 'note.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('synthetic test note'),
    });
    await expect(page.getByText('note.txt')).toBeVisible();
    await page.getByTestId('vault-nav-settings').click();
    await page.getByTestId('private-area-wipe').click();
    await page.getByTestId('private-area-wipe-confirm').click();
    await expect(page.getByTestId('private-area')).toHaveCount(0);
    await expect(page).toHaveURL(/\/$/);
  });

  test('says nothing about the lock on the public screen once one exists', async ({ page }) => {
    await page.goto('/');
    await enterCode(page, '482193');
    await enterCode(page, '482193');
    await expect(page.getByTestId('private-area')).toBeVisible(OPENING);

    await page.getByTestId('private-area-lock').click();
    await expect(page.getByTestId('private-area')).toHaveCount(0);

    // The gesture must not have left anything behind for someone else holding
    // the phone: no wording, no control, and not the code itself on screen.
    const body = page.locator('body');
    await expect(body).not.toContainText(/private area/i);
    await expect(body).not.toContainText(/\bPIN\b/);
    await expect(body).not.toContainText(/auto-?lock/i);
    await expect(body).not.toContainText('482,193');
    await expect(page.getByRole('button', { name: /private|safety|unlock/i })).toHaveCount(0);
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('still renders the calculator shell', async ({ page }) => {
    await page.goto('/');

    // Server-rendered markup, so a slow or failed bundle leaves the user with a
    // readable screen rather than a blank one.
    await expect(page.getByRole('heading', { name: 'zimCalculator' })).toBeVisible();
    await expect(page.getByTestId('calculator-display')).toHaveText('0');
    await expect(page.getByTestId('digit-7')).toBeVisible();
  });
});
