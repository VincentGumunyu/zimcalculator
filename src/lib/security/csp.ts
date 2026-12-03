/**
 * Content Security Policy builder for zimCalculator.
 *
 * Kept pure so both `src/proxy.ts` and unit tests verify the exact policy
 * emitted in production vs development.
 *
 * Directives are chosen to protect Web Crypto keys and browser storage while
 * preserving:
 *  - Next.js App Router runtime and hydration via per-request nonces
 *  - The inline theme-bootstrap script via the same per-request nonce
 *  - Offline PWA service worker (`/sw.js`) and manifest (`/manifest.webmanifest`)
 *  - Encrypted evidence previews (`blob:` images, videos and sandboxed PDFs)
 */

export interface CspOptions {
  /** Per-request cryptographic nonce (base64). */
  readonly nonce?: string;
  /** True only in `next dev`, where React error-stack reconstruction uses `eval`. */
  readonly isDev?: boolean;
  /**
   * Emits `upgrade-insecure-requests`. Defaults to `!isDev`, and can be set to
   * `false` for local HTTP `next start` runs while remaining enabled on HTTPS.
   */
  readonly upgradeInsecureRequests?: boolean;
}

export function buildContentSecurityPolicy({
  nonce,
  isDev = false,
  upgradeInsecureRequests = !isDev,
}: CspOptions = {}): string {
  const scriptParts = ["'self'"];
  if (nonce !== undefined && nonce.length > 0) {
    scriptParts.push(`'nonce-${nonce}'`, "'strict-dynamic'");
  }
  if (isDev) {
    scriptParts.push("'unsafe-eval'");
  }

  const directives = [
    "default-src 'self'",
    `script-src ${scriptParts.join(' ')}`,
    // Tailwind CSS is served from external stylesheets; `'unsafe-inline'` is
    // limited to styles (never scripts) for Next.js built-in fallback markup.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "media-src 'self' blob:",
    'frame-src blob:',
    "font-src 'self'",
    "connect-src 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ];

  if (upgradeInsecureRequests) {
    directives.push('upgrade-insecure-requests');
  }

  return directives.join('; ');
}

/** Strict baseline CSP for non-HTML endpoints (e.g., `/api/*`). */
export const API_CSP_HEADER = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'";
