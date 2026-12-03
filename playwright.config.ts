import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.PORT ?? 3000);
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? `http://127.0.0.1:${PORT}`;

/**
 * The bundled Chromium is the default. On locked-down networks where the
 * browser download is blocked, set `PLAYWRIGHT_CHANNEL=chrome` or `=msedge` to
 * run against a browser that is already installed on the machine. An
 * unrecognised value is ignored, so a typo cannot fail a whole run.
 */
const SYSTEM_CHANNELS = ['chrome', 'msedge'] as const;
type SystemChannel = (typeof SYSTEM_CHANNELS)[number];

function resolveChannel(): SystemChannel | undefined {
  const requested = process.env.PLAYWRIGHT_CHANNEL;
  return SYSTEM_CHANNELS.find((candidate) => candidate === requested);
}

const channel = resolveChannel();

/**
 * Browser-level tests. Run `npx playwright install chromium` once before the
 * first run. These tests never contact a real emergency gateway: the manual
 * delivery provider is the default and performs no network calls.
 */
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  timeout: 30_000,
  expect: { timeout: 5_000 },
  use: {
    baseURL,
    trace: 'retain-on-failure',
    video: 'off',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'android-chrome',
      use: {
        ...devices['Pixel 7'],
        // Chrome on Android is the primary pilot target.
        channel,
      },
    },
    {
      name: 'desktop-chromium',
      use: { ...devices['Desktop Chrome'], channel },
    },
  ],
  webServer: process.env.PLAYWRIGHT_SKIP_WEBSERVER
    ? undefined
    : {
        command: 'npm run dev',
        url: `${baseURL}/api/health`,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
});
