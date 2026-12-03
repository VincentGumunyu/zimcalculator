/**
 * Shared PWA identity.
 *
 * The manifest route, the document metadata and the tests all read from here so
 * an icon or colour cannot drift out of step with the file on disk.
 */

export const PWA_MANIFEST_PATH = '/manifest.webmanifest';

/** Deep plum, the identity colour used by the calculator header. */
export const PWA_THEME_COLOR = '#4a2c5a';

/** Warm off-white, the page colour behind the calculator. */
export const PWA_BACKGROUND_COLOR = '#f9f6f0';

export const PWA_DESCRIPTION =
  'An offline-ready scientific calculator for everyday arithmetic, trigonometry and calculation history.';

export const PWA_ICON_192 = '/icons/icon-192x192.png';
export const PWA_ICON_512 = '/icons/icon-512x512.png';
export const PWA_ICON_MASKABLE = '/icons/maskable-512x512.png';
export const PWA_APPLE_TOUCH_ICON = '/icons/apple-touch-icon.png';
export const PWA_FAVICON = '/favicon.ico';

export interface PwaIcon {
  readonly src: string;
  readonly sizes: string;
  readonly type: 'image/png';
  readonly purpose?: 'any' | 'maskable';
}

export const PWA_ICONS: readonly PwaIcon[] = [
  { src: PWA_ICON_192, sizes: '192x192', type: 'image/png', purpose: 'any' },
  { src: PWA_ICON_512, sizes: '512x512', type: 'image/png', purpose: 'any' },
  { src: PWA_ICON_MASKABLE, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
];
