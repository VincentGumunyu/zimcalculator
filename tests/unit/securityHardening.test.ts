import { describe, expect, it, vi } from 'vitest';
import { metadata as rootMetadata } from '@/app/layout';
import manifest from '@/app/manifest';
import { PWA_DESCRIPTION } from '@/features/pwa';
import { API_CSP_HEADER, buildContentSecurityPolicy } from '@/lib/security/csp';

const notFoundMock = vi.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
});

vi.mock('next/navigation', () => ({
  notFound: () => notFoundMock(),
}));

describe('direct /vault route neutralisation', () => {
  it('returns a neutral notFound response for all legacy /vault routes', async () => {
    const routes = [
      () => import('@/app/vault/page'),
      () => import('@/app/vault/diary/page'),
      () => import('@/app/vault/evidence/page'),
      () => import('@/app/vault/help/page'),
    ];

    for (const loadRoute of routes) {
      notFoundMock.mockClear();
      const mod = await loadRoute();
      expect(() => mod.default()).toThrow('NEXT_NOT_FOUND');
      expect(notFoundMock).toHaveBeenCalledTimes(1);
    }
  });
});

describe('public metadata discretion', () => {
  const FORBIDDEN_TERMS = /\b(gbv|survivor|safety|private area|vault|abuse|coercion|pin)\b/i;

  it('uses neutral calculator copy in PWA manifest and root HTML metadata', () => {
    const webManifest = manifest();
    expect(PWA_DESCRIPTION).not.toMatch(FORBIDDEN_TERMS);
    expect(webManifest.description).toBe(PWA_DESCRIPTION);
    expect(String(rootMetadata.description ?? '')).toBe(PWA_DESCRIPTION);
    expect(webManifest.name).toBe('zimCalculator');
    expect(rootMetadata.applicationName).toBe('zimCalculator');
  });

  it('sets a noindex robots policy on root metadata', () => {
    expect(rootMetadata.robots).toMatchObject({
      index: false,
      follow: false,
      nocache: true,
    });
  });
});

describe('content security policy', () => {
  it('builds a strict production policy with per-request nonce and no unsafe-inline scripts', () => {
    const csp = buildContentSecurityPolicy({ nonce: 'dGVzdG5vbmNlMTIzNDU2Nw==', isDev: false });

    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain(
      "script-src 'self' 'nonce-dGVzdG5vbmNlMTIzNDU2Nw==' 'strict-dynamic'",
    );
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("worker-src 'self'");
    expect(csp).toContain("manifest-src 'self'");
    expect(csp).toContain("img-src 'self' blob: data:");
    expect(csp).toContain("media-src 'self' blob:");
    expect(csp).toContain('frame-src blob:');
    expect(csp).toContain('upgrade-insecure-requests');
  });

  it('allows unsafe-eval only in development and omits upgrade-insecure-requests for local HTTP', () => {
    const csp = buildContentSecurityPolicy({ nonce: 'devnonce', isDev: true });

    expect(csp).toContain("'unsafe-eval'");
    expect(csp).not.toContain('upgrade-insecure-requests');
  });

  it('locks down API endpoints with default-src none', () => {
    expect(API_CSP_HEADER).toContain("default-src 'none'");
    expect(API_CSP_HEADER).toContain("frame-ancestors 'none'");
  });
});
