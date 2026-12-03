import { NextResponse, type NextRequest } from 'next/server';
import { buildContentSecurityPolicy } from '@/lib/security/csp';

const SHELL_PATHS = new Set(['/', '/calculator']);

function generateNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

function isHttpsRequest(request: NextRequest): boolean {
  const forwardedProto = request.headers.get('x-forwarded-proto');
  if (forwardedProto !== null) {
    return forwardedProto.split(',')[0]?.trim().toLowerCase() === 'https';
  }
  return request.nextUrl.protocol === 'https:';
}

/**
 * Next.js 16 Proxy: attaches a per-request CSP nonce to every HTML page render.
 *
 * Next.js automatically reads `Content-Security-Policy` from the forwarded
 * request headers and applies the nonce to framework/hydration inline scripts,
 * while `RootLayout` reads `x-nonce` for the theme-bootstrap inline script.
 */
export function proxy(request: NextRequest) {
  const nonce = generateNonce();
  const isDev = process.env.NODE_ENV === 'development';
  const csp = buildContentSecurityPolicy({
    nonce,
    isDev,
    upgradeInsecureRequests: !isDev && isHttpsRequest(request),
  });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });

  response.headers.set('Content-Security-Policy', csp);

  // Public calculator shell pages carry a per-request nonce so shared CDNs
  // must never cache them (`private, no-cache`), while omitting `no-store` lets
  // the user's own offline service worker cache the paired HTML + CSP locally.
  if (SHELL_PATHS.has(request.nextUrl.pathname)) {
    response.headers.set('Cache-Control', 'private, no-cache');
  }

  return response;
}

export const config = {
  matcher: [
    {
      source:
        '/((?!api|_next/static|_next/image|icons/|favicon\\.ico|sw\\.js|offline\\.html|manifest\\.webmanifest).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
