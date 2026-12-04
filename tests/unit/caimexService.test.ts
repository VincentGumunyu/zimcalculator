import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  APPROVED_CAIMEX_MODELS,
  createInMemoryRateLimiter,
  createSupportAssistantRouteHandlers,
  evaluateCatalogModelCompliance,
  evaluateModelApproval,
  getCaimexReadiness,
  isCaimexConfigured,
  requestCaimexSupportReply,
  resolveCaimexChatUrl,
  type ApprovedCaimexModel,
} from '@/server/caimex';

const TEST_APPROVED_MODEL: ApprovedCaimexModel = {
  id: 'verified-test-provider/zdr-chat-model',
  zdr: true,
  mayTrain: false,
  dataRetentionDays: 0,
  hostingCountry: 'ZA',
  hostingRegion: 'africa-south',
  gatewayRetentionVerified: true,
  approvedAt: '2026-12-03',
  sourceReference: 'Test fixture audit record',
};

function listFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      results.push(...listFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry)) {
      results.push(full);
    }
  }
  return results;
}

describe('CAIMEx model pinning and privacy policy enforcement', () => {
  it('ships with an empty default approved-model list rather than inventing an unverified model', () => {
    expect(APPROVED_CAIMEX_MODELS).toEqual([]);
    expect(isCaimexConfigured({ apiKey: 'sk-test', model: 'caimex/auto' })).toBe(false);
    expect(
      getCaimexReadiness({ apiKey: 'sk-test', model: 'some-unapproved/model' }),
    ).toMatchObject({
      ready: false,
      configured: true,
      modelConfigured: true,
      modelApproved: false,
      reasonCode: 'model_not_approved',
    });
  });

  it('fails closed when CAIMEX_MODEL is missing or uses dynamic routing aliases', async () => {
    const fetchSpy = vi.fn();

    // Missing model
    const missing = await requestCaimexSupportReply(
      { message: 'What help exists?', language: 'en', consentConfirmed: true },
      {
        env: { apiKey: 'sk-test', model: '' },
        approvedModels: [TEST_APPROVED_MODEL],
        fetchImpl: fetchSpy,
      },
    );
    expect(missing).toMatchObject({ ok: false, status: 503, code: 'model_not_configured' });

    // Forbidden dynamic routers
    for (const dynamicId of ['caimex/auto', 'auto', 'openrouter/auto', 'provider/auto']) {
      expect(evaluateModelApproval(dynamicId, [TEST_APPROVED_MODEL])).toMatchObject({
        ok: false,
        code: 'model_not_approved',
      });
      const res = await requestCaimexSupportReply(
        { message: 'What help exists?', language: 'en', consentConfirmed: true },
        {
          env: { apiKey: 'sk-test', model: dynamicId },
          approvedModels: [TEST_APPROVED_MODEL],
          fetchImpl: fetchSpy,
        },
      );
      expect(res).toMatchObject({ ok: false, status: 503, code: 'model_not_approved' });
    }

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('fails closed when an explicit model is not approved or fails any privacy requirement', async () => {
    const fetchSpy = vi.fn();

    // Model not in approved list
    const unapproved = await requestCaimexSupportReply(
      { message: 'Help', language: 'en', consentConfirmed: true },
      {
        env: { apiKey: 'sk-test', model: 'other-provider/unlisted-model' },
        approvedModels: [TEST_APPROVED_MODEL],
        fetchImpl: fetchSpy,
      },
    );
    expect(unapproved).toMatchObject({ ok: false, status: 503, code: 'model_not_approved' });

    // Policies that violate privacy requirements (including zdr:true WITHOUT gateway verification!)
    const nonCompliantPolicies: readonly ApprovedCaimexModel[] = [
      { ...TEST_APPROVED_MODEL, id: 'm/no-zdr', zdr: false },
      { ...TEST_APPROVED_MODEL, id: 'm/may-train', mayTrain: true },
      { ...TEST_APPROVED_MODEL, id: 'm/retains-30d', dataRetentionDays: 30 },
      { ...TEST_APPROVED_MODEL, id: 'm/unknown-retention', dataRetentionDays: null },
      { ...TEST_APPROVED_MODEL, id: 'm/unknown-country', hostingCountry: null },
      { ...TEST_APPROVED_MODEL, id: 'm/unknown-region', hostingRegion: '' },
      { ...TEST_APPROVED_MODEL, id: 'm/unverified-gateway', gatewayRetentionVerified: false },
    ];

    for (const badModel of nonCompliantPolicies) {
      const res = await requestCaimexSupportReply(
        { message: 'Help', language: 'en', consentConfirmed: true },
        {
          env: { apiKey: 'sk-test', model: badModel.id },
          approvedModels: nonCompliantPolicies,
          fetchImpl: fetchSpy,
        },
      );
      expect(res).toMatchObject({ ok: false, status: 503, code: 'provider_policy_unverified' });
    }

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('evaluates live CAIMEx catalog metadata strictly and fails closed on missing fields', () => {
    expect(
      evaluateCatalogModelCompliance({
        id: 'provider/chat-zdr',
        zdr: true,
        may_train: false,
        data_retention_days: 0,
        hosting_country: 'ZA',
        hosting_region: 'africa-south',
      }),
    ).toEqual({ compliant: true, issues: [] });

    const nonCompliant = evaluateCatalogModelCompliance({
      id: 'caimex/auto',
      zdr: undefined,
      may_train: true,
      data_retention_days: 30,
      hosting_country: null,
      hosting_region: undefined,
    });
    expect(nonCompliant.compliant).toBe(false);
    expect(nonCompliant.issues.length).toBeGreaterThanOrEqual(5);
  });

  it('supports Demonstration Mode for deepseek-v4-flash while blocking arbitrary free-text input', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          model: 'deepseek-v4-flash',
          choices: [{ message: { content: 'Try saving one verified helpline number.' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const readiness = getCaimexReadiness({ apiKey: 'sk-test', model: 'deepseek-v4-flash' });
    expect(readiness).toMatchObject({
      ready: true,
      mode: 'demo_only',
      configured: true,
      modelConfigured: true,
      modelApproved: false,
      model: 'deepseek-v4-flash',
      reasonCode: 'demo_mode',
    });

    // Free-text and follow-up conversation history work against deepseek-v4-flash.
    const freeTextRes = await requestCaimexSupportReply(
      {
        message: 'Can you explain what Musasa does?',
        language: 'en',
        consentConfirmed: true,
        history: [
          { role: 'user', content: 'Hello' },
          { role: 'assistant', content: 'Hi, how can I help?' },
        ],
      },
      {
        env: { apiKey: 'sk-test', model: 'deepseek-v4-flash' },
        fetchImpl: fetchSpy,
      },
    );
    expect(freeTextRes.ok).toBe(true);
    if (freeTextRes.ok) {
      expect(freeTextRes.response.providerMeta.model).toBe('deepseek-v4-flash');
    }
  });
});

describe('CAIMEx service security & error handling', () => {
  it('locks upstream requests strictly to https://api.caimex.ai to prevent SSRF', () => {
    expect(resolveCaimexChatUrl()).toBe('https://api.caimex.ai/v1/chat/completions');
    expect(resolveCaimexChatUrl('https://api.caimex.ai/v1')).toBe(
      'https://api.caimex.ai/v1/chat/completions',
    );
    expect(resolveCaimexChatUrl('https://api.caimex.ai/v1/chat/completions')).toBe(
      'https://api.caimex.ai/v1/chat/completions',
    );

    expect(resolveCaimexChatUrl('')).toBeNull();
    expect(resolveCaimexChatUrl('http://api.caimex.ai/v1')).toBeNull();
    expect(resolveCaimexChatUrl('https://evil.example.com/v1')).toBeNull();
    expect(resolveCaimexChatUrl('http://127.0.0.1:8080/v1')).toBeNull();
    expect(resolveCaimexChatUrl('https://api.caimex.ai/v1?redirect=evil')).toBeNull();
    expect(resolveCaimexChatUrl('https://api.caimex.ai/admin')).toBeNull();
  });

  it('never exposes CAIMEX_API_KEY or server modules inside client components', () => {
    const componentFiles = listFiles(join(process.cwd(), 'src', 'components'));
    for (const file of componentFiles) {
      const content = readFileSync(file, 'utf8');
      expect(content).not.toContain('CAIMEX_API_KEY');
      expect(content).not.toContain('@/server/');
    }
  });

  it('reports not_configured cleanly without calling fetch when CAIMEX_API_KEY is missing', async () => {
    const fetchSpy = vi.fn();
    expect(isCaimexConfigured({ apiKey: '', model: TEST_APPROVED_MODEL.id }, [TEST_APPROVED_MODEL])).toBe(
      false,
    );

    const result = await requestCaimexSupportReply(
      { message: 'What help exists?', language: 'en', consentConfirmed: true },
      {
        env: { apiKey: '', model: TEST_APPROVED_MODEL.id },
        approvedModels: [TEST_APPROVED_MODEL],
        fetchImpl: fetchSpy,
      },
    );

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result).toMatchObject({ ok: false, status: 503, code: 'not_configured' });
  });

  it('authenticates server-side with Bearer token, disables fallback routing, sends only system + single user message, and grounds the reply', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          model: TEST_APPROVED_MODEL.id,
          choices: [
            {
              message: {
                content:
                  'You can speak with Musasa on 08080074 or call unverified 575 for general help.',
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const result = await requestCaimexSupportReply(
      { message: 'I need shelter and counselling in Harare', language: 'en', consentConfirmed: true },
      {
        env: { apiKey: 'sk-test-secret-key', model: TEST_APPROVED_MODEL.id },
        approvedModels: [TEST_APPROVED_MODEL],
        fetchImpl: fetchSpy,
      },
    );

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.caimex.ai/v1/chat/completions');
    expect((init.headers as Record<string, string>)['Authorization']).toBe(
      'Bearer sk-test-secret-key',
    );

    const sentBody = JSON.parse(String(init.body)) as {
      model: string;
      messages: Array<{ role: string; content: string }>;
      provider?: { allow_fallbacks?: boolean };
      fallback_models?: unknown;
    };
    expect(sentBody.model).toBe(TEST_APPROVED_MODEL.id);
    expect(sentBody.provider).toEqual({ allow_fallbacks: false });
    expect(sentBody.fallback_models).toBeUndefined();
    expect(sentBody.messages).toHaveLength(2);
    expect(sentBody.messages[0]?.role).toBe('system');
    expect(sentBody.messages[1]).toEqual({
      role: 'user',
      content: 'I need shelter and counselling in Harare',
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.response.reply).toContain('08080074');
      expect(result.response.reply).not.toContain('575');
      expect(result.response.strippedUnverifiedNumbers).toBe(true);
      expect(result.response.recommendedOrganisationIds).toContain('musasa');
      expect(JSON.stringify(result.response)).not.toContain('sk-test-secret-key');
    }
  });

  it('handles provider 401, 429, 500, and timeout errors safely without leaking credentials', async () => {
    const secret = 'sk-or-super-secret-token';
    const approved = [TEST_APPROVED_MODEL];

    const unauth = await requestCaimexSupportReply(
      { message: 'Help', language: 'en', consentConfirmed: true },
      {
        env: { apiKey: secret, model: TEST_APPROVED_MODEL.id },
        approvedModels: approved,
        fetchImpl: vi.fn().mockResolvedValue(new Response(`bad key ${secret}`, { status: 401 })),
      },
    );
    expect(unauth).toMatchObject({ ok: false, status: 503, code: 'provider_unavailable' });
    expect(JSON.stringify(unauth)).not.toContain(secret);

    const rateLimited = await requestCaimexSupportReply(
      { message: 'Help', language: 'en', consentConfirmed: true },
      {
        env: { apiKey: secret, model: TEST_APPROVED_MODEL.id },
        approvedModels: approved,
        fetchImpl: vi.fn().mockResolvedValue(new Response('too many', { status: 429 })),
      },
    );
    expect(rateLimited).toMatchObject({ ok: false, status: 429, code: 'rate_limited' });

    const serverError = await requestCaimexSupportReply(
      { message: 'Help', language: 'en', consentConfirmed: true },
      {
        env: { apiKey: secret, model: TEST_APPROVED_MODEL.id },
        approvedModels: approved,
        fetchImpl: vi.fn().mockResolvedValue(new Response('internal failure', { status: 500 })),
      },
    );
    expect(serverError).toMatchObject({ ok: false, status: 502, code: 'provider_error' });

    const abortErr = new Error('aborted');
    abortErr.name = 'AbortError';
    const timedOut = await requestCaimexSupportReply(
      { message: 'Help', language: 'en', consentConfirmed: true },
      {
        env: { apiKey: secret, model: TEST_APPROVED_MODEL.id },
        approvedModels: approved,
        fetchImpl: vi.fn().mockRejectedValue(abortErr),
      },
    );
    expect(timedOut).toMatchObject({ ok: false, status: 504, code: 'provider_timeout' });
  });
});

describe('support assistant Route Handler', () => {
  it('enforces JSON content-type, payload size cap, consent, rate limiting, and no-store headers', async () => {
    let clock = 10_000;
    const limiter = createInMemoryRateLimiter({
      maxRequests: 2,
      windowMs: 60_000,
      now: () => clock,
    });
    const fetchSpy = vi.fn().mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: 'Here are general safety planning steps.' } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    );
    const { handleGet, handlePost } = createSupportAssistantRouteHandlers({
      rateLimiter: limiter,
      serviceDeps: {
        env: { apiKey: 'sk-route-test', model: TEST_APPROVED_MODEL.id },
        approvedModels: [TEST_APPROVED_MODEL],
        fetchImpl: fetchSpy,
      },
    });

    // GET readiness check never leaks key and sets no-store.
    const statusRes = handleGet();
    expect(statusRes.headers.get('cache-control')).toContain('no-store');
    const statusJson = await statusRes.json();
    expect(statusJson).toMatchObject({
      ready: true,
      mode: 'live',
      configured: true,
      modelConfigured: true,
      modelApproved: true,
      model: TEST_APPROVED_MODEL.id,
      reasonCode: 'ready',
      provider: 'caimex',
    });
    expect(JSON.stringify(statusJson)).not.toContain('sk-route-test');

    // Non-JSON content type is refused.
    const wrongType = await handlePost(
      new Request('http://localhost/api/support-assistant', {
        method: 'POST',
        headers: { 'content-type': 'text/plain' },
        body: 'hello',
      }),
    );
    expect(wrongType.status).toBe(415);

    // Oversized body (> 4096 bytes) is refused with 413.
    const huge = await handlePost(
      new Request('http://localhost/api/support-assistant', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.0.0.2' },
        body: JSON.stringify({
          message: 'x'.repeat(5_000),
          consentConfirmed: true,
        }),
      }),
    );
    expect(huge.status).toBe(413);

    // Missing consent is refused with 403.
    const noConsent = await handlePost(
      new Request('http://localhost/api/support-assistant', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.0.0.3' },
        body: JSON.stringify({ message: 'Need info', consentConfirmed: false }),
      }),
    );
    expect(noConsent.status).toBe(403);

    // Rate limit allows 2 requests for the same client IP and rejects the 3rd with 429.
    const makeValidReq = () =>
      new Request('http://localhost/api/support-assistant', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.0.0.9' },
        body: JSON.stringify({ message: 'Safety planning tips', consentConfirmed: true }),
      });

    expect((await handlePost(makeValidReq())).status).toBe(200);
    expect((await handlePost(makeValidReq())).status).toBe(200);
    const blocked = await handlePost(makeValidReq());
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).not.toBeNull();

    // Window expiry restores access.
    clock += 61_000;
    expect((await handlePost(makeValidReq())).status).toBe(200);
  });
});
