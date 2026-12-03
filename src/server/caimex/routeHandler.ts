import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  MAX_ASSISTANT_REQUEST_BYTES,
  validateAssistantRequest,
  type SupportAssistantErrorCode,
} from '@/features/supportAssistant';
import { API_CSP_HEADER } from '@/lib/security/csp';
import { createInMemoryRateLimiter, type RateLimiter } from './rateLimit';
import {
  getCaimexReadiness,
  readServerCaimexEnv,
  requestCaimexSupportReply,
  type CaimexServiceDependencies,
} from './service';

function buildSecurityHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    'Cache-Control': 'no-store, max-age=0',
    'Content-Security-Policy': API_CSP_HEADER,
    'X-Content-Type-Options': 'nosniff',
    ...extra,
  };
}

function errorResponse(
  status: number,
  code: SupportAssistantErrorCode,
  error: string,
  extraHeaders: Record<string, string> = {},
): NextResponse {
  return NextResponse.json(
    { ok: false, code, error },
    { status, headers: buildSecurityHeaders(extraHeaders) },
  );
}

function rateLimitBucketFor(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  const firstIp = forwarded?.split(',')[0]?.trim() || request.headers.get('x-real-ip') || 'local';
  return createHash('sha256').update(firstIp).digest('hex').slice(0, 16);
}

export interface SupportAssistantRouteOptions {
  readonly rateLimiter?: RateLimiter;
  readonly serviceDeps?: CaimexServiceDependencies;
}

export function createSupportAssistantRouteHandlers(
  options: SupportAssistantRouteOptions = {},
) {
  const rateLimiter =
    options.rateLimiter ??
    createInMemoryRateLimiter({
      maxRequests: 10,
      windowMs: 60_000,
    });

  function handleGet(): NextResponse {
    const env = options.serviceDeps?.env ?? readServerCaimexEnv();
    const readiness = getCaimexReadiness(env, options.serviceDeps?.approvedModels);

    return NextResponse.json(readiness, { headers: buildSecurityHeaders() });
  }

  async function handlePost(request: Request): Promise<NextResponse> {
    const contentType = request.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().includes('application/json')) {
      return errorResponse(415, 'invalid_request', 'Requests must be sent as JSON.');
    }

    const contentLengthHeader = request.headers.get('content-length');
    if (contentLengthHeader !== null) {
      const declaredLength = Number(contentLengthHeader);
      if (Number.isFinite(declaredLength) && declaredLength > MAX_ASSISTANT_REQUEST_BYTES) {
        return errorResponse(
          413,
          'payload_too_large',
          'That message is too large. Please keep your question short and focused.',
        );
      }
    }

    const rateDecision = rateLimiter.check(rateLimitBucketFor(request));
    if (!rateDecision.allowed) {
      return errorResponse(
        429,
        'rate_limited',
        'Too many requests in a short time. Please wait a moment before trying again.',
        { 'Retry-After': String(rateDecision.retryAfterSeconds) },
      );
    }

    let rawText: string;
    try {
      rawText = await request.text();
    } catch {
      return errorResponse(400, 'invalid_request', 'Could not read the request body.');
    }

    if (Buffer.byteLength(rawText, 'utf8') > MAX_ASSISTANT_REQUEST_BYTES) {
      return errorResponse(
        413,
        'payload_too_large',
        'That message is too large. Please keep your question short and focused.',
      );
    }

    let parsedBody: unknown;
    try {
      parsedBody = JSON.parse(rawText);
    } catch {
      return errorResponse(400, 'invalid_request', 'The request body was not valid JSON.');
    }

    const validation = validateAssistantRequest(parsedBody);
    if (!validation.ok) {
      return errorResponse(validation.status, validation.code, validation.error);
    }

    const result = await requestCaimexSupportReply(validation.data, options.serviceDeps);
    if (!result.ok) {
      return errorResponse(result.status, result.code, result.error);
    }

    return NextResponse.json(result.response, {
      status: 200,
      headers: buildSecurityHeaders(),
    });
  }

  return { handleGet, handlePost };
}
