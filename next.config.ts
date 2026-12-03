import type { NextConfig } from 'next';
import { API_CSP_HEADER } from './src/lib/security/csp';

/**
 * Security-relevant response headers.
 *
 * Page routes receive a per-request nonce-based `Content-Security-Policy` from
 * `src/proxy.ts`. API routes additionally receive a lock-down `default-src 'none'`
 * CSP here, and the service worker is served uncached so deployments never pin
 * an older worker.
 */
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  {
    key: 'Permissions-Policy',
    // Geolocation is requested only after explicit user action in SOS or Help Centres.
    value: 'camera=(), microphone=(), geolocation=(self), payment=(), usb=()',
  },
];

const noStoreHeaders = [{ key: 'Cache-Control', value: 'no-store, max-age=0' }];

const apiSecurityHeaders = [
  ...noStoreHeaders,
  { key: 'Content-Security-Policy', value: API_CSP_HEADER },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  /**
   * Next 16 blocks cross-origin requests for dev resources (HMR, the error
   * overlay) unless the origin is listed. The browser tests drive the app over
   * 127.0.0.1, and without this entry the page never hydrates and every
   * interaction test fails against a static-looking screen. Dev only.
   */
  allowedDevOrigins: ['127.0.0.1', 'localhost'],
  // Sensitive screens must never be cached by a shared proxy or the browser.
  productionBrowserSourceMaps: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: securityHeaders,
      },
      {
        // The worker controls update checks itself; never let an HTTP cache
        // pin an old copy. The scope header allows it to serve the whole app.
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
      {
        // Anything under the private area is never cacheable by a proxy.
        source: '/safety/:path*',
        headers: noStoreHeaders,
      },
      {
        source: '/vault',
        headers: noStoreHeaders,
      },
      {
        source: '/vault/:path*',
        headers: noStoreHeaders,
      },
      {
        source: '/api/:path*',
        headers: apiSecurityHeaders,
      },
    ];
  },
};

export default nextConfig;
