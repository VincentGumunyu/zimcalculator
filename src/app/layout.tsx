import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { PwaRegistration } from '@/components/pwa/PwaRegistration';
import {
  PWA_APPLE_TOUCH_ICON,
  PWA_DESCRIPTION,
  PWA_FAVICON,
  PWA_ICON_192,
  PWA_ICON_512,
  PWA_MANIFEST_PATH,
} from '@/features/pwa';
import { buildThemeBootstrapScript } from '@/features/settings/theme';
import { SettingsProvider } from '@/features/settings';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'zimCalculator',
    template: '%s · zimCalculator',
  },
  description: PWA_DESCRIPTION,
  applicationName: 'zimCalculator',
  manifest: PWA_MANIFEST_PATH,
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: {
      index: false,
      follow: false,
      noimageindex: true,
    },
  },
  icons: {
    icon: [
      { url: PWA_ICON_192, sizes: '192x192', type: 'image/png' },
      { url: PWA_ICON_512, sizes: '512x512', type: 'image/png' },
      { url: PWA_FAVICON, sizes: 'any' },
    ],
    shortcut: [PWA_FAVICON],
    apple: [{ url: PWA_APPLE_TOUCH_ICON, sizes: '180x180', type: 'image/png' }],
  },
  appleWebApp: {
    capable: true,
    title: 'zimCalculator',
    statusBarStyle: 'default',
  },
  // Stops Android and iOS from turning digit strings into phone number links.
  formatDetection: { telephone: false, address: false, email: false, date: false },
  other: {
    // The private area must never be indexed or previewed by a search engine.
    'mobile-web-app-capable': 'yes',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // Zoom is deliberately NOT disabled: pinch zoom is an accessibility need.
  maximumScale: 5,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f9f6f0' },
    { media: '(prefers-color-scheme: dark)', color: '#131017' },
  ],
};

export default async function RootLayout({
  children,
}: {
  readonly children: ReactNode;
}) {
  const nonce = (await headers()).get('x-nonce') ?? undefined;

  return (
    <html lang="en" suppressHydrationWarning>
      <body className="antialiased">
        {/*
          Applies the saved colour scheme before the first paint. Runs with the
          per-request CSP nonce supplied by `src/proxy.ts` so strict script-src
          enforcement never requires `'unsafe-inline'`.
        */}
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{ __html: buildThemeBootstrapScript() }}
        />
        {/*
          Development servers rewrite their assets constantly, so the offline
          worker is installed only by a production build. The worker itself is
          registered from a bundled client component, never from a script tag.
        */}
        {process.env.NODE_ENV === 'production' ? <PwaRegistration /> : null}
        <SettingsProvider>{children}</SettingsProvider>
      </body>
    </html>
  );
}
