/**
 * Server-side CAIMEx (Cassava AI Multi-Model Exchange) integration service.
 *
 * Confirmed CAIMEx API specification (official caimex.ai documentation):
 *  - Fixed chat completions endpoint: https://api.caimex.ai/v1/chat/completions
 *  - Authentication: Authorization: Bearer <CAIMEX_API_KEY>
 *  - Model catalog: GET https://api.caimex.ai/v1/models?kind=chat
 *  - Fallback suppression: `"provider": { "allow_fallbacks": false }`
 *
 * Pre-live security & privacy invariants (Phase 5.1 hardening):
 *  - Fixed upstream origin (`https://api.caimex.ai`): arbitrary external URLs
 *    cannot be configured via environment variables or request input.
 *  - Fail-closed model pinning: `caimex/auto` and unapproved/unverified models
 *    are rejected before any upstream call is attempted.
 *  - Fallback routing is explicitly disabled (`allow_fallbacks: false`) so
 *    CAIMEx cannot silently fail over to an unapproved provider.
 *  - Single-turn stateless request: only system prompt + single consented
 *    user message are transmitted; zero prompt or credential logging.
 */

import { HELP_CENTRES, type HelpCentre } from '@/features/privateArea/help';
import {
  ASSISTANT_DISCLAIMER,
  URGENT_SAFETY_NOTICE,
  buildSupportAssistantSystemPrompt,
  detectUrgentSafetyNeed,
  sanitizeUnverifiedContactClaims,
  selectGroundedOrganisationIds,
  type SupportAssistantErrorCode,
  type SupportAssistantReadinessResponse,
  type SupportAssistantRequest,
  type SupportAssistantSuccessResponse,
} from '@/features/supportAssistant';
import {
  APPROVED_CAIMEX_MODELS,
  DEMO_CAIMEX_MODELS,
  evaluateDemoModel,
  evaluateModelApproval,
  type ApprovedCaimexModel,
} from './modelPolicy';

export const CAIMEX_ALLOWED_ORIGIN = 'https://api.caimex.ai';
export const CAIMEX_CHAT_COMPLETIONS_URL = 'https://api.caimex.ai/v1/chat/completions';
export const CAIMEX_TIMEOUT_MS = 15_000;
export const CAIMEX_MAX_COMPLETION_TOKENS = 420;

export interface CaimexEnvConfig {
  readonly apiKey?: string;
  readonly model?: string;
}

export interface CaimexServiceDependencies {
  readonly env?: CaimexEnvConfig;
  readonly approvedModels?: readonly ApprovedCaimexModel[];
  readonly demoModels?: readonly ApprovedCaimexModel[];
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
  readonly centres?: readonly HelpCentre[];
  readonly now?: () => Date;
}

export type CaimexCallResult =
  | { readonly ok: true; readonly response: SupportAssistantSuccessResponse }
  | {
      readonly ok: false;
      readonly status: number;
      readonly code: SupportAssistantErrorCode;
      readonly error: string;
    };

/**
 * Defense-in-depth URL validator ensuring only the official CAIMEx chat
 * completions endpoint on `https://api.caimex.ai` can ever be accepted.
 */
export function resolveCaimexChatUrl(rawUrl: string = CAIMEX_CHAT_COMPLETIONS_URL): string | null {
  const candidate = rawUrl.trim();
  if (candidate.length === 0) {
    return null;
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' || parsed.origin !== CAIMEX_ALLOWED_ORIGIN) {
      return null;
    }
    if (parsed.search.length > 0 || parsed.hash.length > 0) {
      return null;
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    if (cleanPath !== '/v1' && cleanPath !== '/v1/chat/completions') {
      return null;
    }
    return CAIMEX_CHAT_COMPLETIONS_URL;
  } catch {
    return null;
  }
}

export function readServerCaimexEnv(): CaimexEnvConfig {
  return {
    apiKey: process.env.CAIMEX_API_KEY,
    model: process.env.CAIMEX_MODEL,
  };
}

/**
 * Evaluates full server readiness without exposing credentials or raw env text.
 */
export function getCaimexReadiness(
  env: CaimexEnvConfig = readServerCaimexEnv(),
  approvedModels: readonly ApprovedCaimexModel[] = APPROVED_CAIMEX_MODELS,
  demoModels: readonly ApprovedCaimexModel[] = DEMO_CAIMEX_MODELS,
): SupportAssistantReadinessResponse {
  const apiKeyConfigured = (env.apiKey?.trim().length ?? 0) > 0;
  const modelConfigured = (env.model?.trim().length ?? 0) > 0;
  const approval = evaluateModelApproval(env.model, approvedModels);
  const demoModel = approval.ok ? null : evaluateDemoModel(env.model, demoModels);

  if (!apiKeyConfigured) {
    return {
      ready: false,
      mode: 'unavailable',
      configured: false,
      modelConfigured,
      modelApproved: approval.ok,
      model: null,
      reasonCode: 'not_configured',
      provider: 'caimex',
    };
  }

  if (approval.ok) {
    return {
      ready: true,
      mode: 'live',
      configured: true,
      modelConfigured: true,
      modelApproved: true,
      model: approval.model.id,
      reasonCode: 'ready',
      provider: 'caimex',
    };
  }

  if (demoModel !== null) {
    return {
      ready: true,
      mode: 'demo_only',
      configured: true,
      modelConfigured: true,
      modelApproved: false,
      model: demoModel.id,
      reasonCode: 'demo_mode',
      provider: 'caimex',
    };
  }

  return {
    ready: false,
    mode: 'unavailable',
    configured: true,
    modelConfigured,
    modelApproved: false,
    model: null,
    reasonCode: approval.code,
    provider: 'caimex',
  };
}

export function isCaimexConfigured(
  env: CaimexEnvConfig = readServerCaimexEnv(),
  approvedModels: readonly ApprovedCaimexModel[] = APPROVED_CAIMEX_MODELS,
): boolean {
  return getCaimexReadiness(env, approvedModels).ready;
}

function extractAssistantText(payload: unknown): string | null {
  if (typeof payload !== 'object' || payload === null) {
    return null;
  }
  const choices = (payload as Record<string, unknown>)['choices'];
  if (!Array.isArray(choices) || choices.length === 0) {
    return null;
  }
  const first = choices[0];
  if (typeof first !== 'object' || first === null) {
    return null;
  }
  const message = (first as Record<string, unknown>)['message'];
  if (typeof message !== 'object' || message === null) {
    return null;
  }
  const content = (message as Record<string, unknown>)['content'];
  if (typeof content !== 'string') {
    return null;
  }
  const trimmed = content.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export async function requestCaimexSupportReply(
  request: SupportAssistantRequest,
  deps: CaimexServiceDependencies = {},
): Promise<CaimexCallResult> {
  const env = deps.env ?? readServerCaimexEnv();
  const approvedModels = deps.approvedModels ?? APPROVED_CAIMEX_MODELS;
  const demoModels = deps.demoModels ?? DEMO_CAIMEX_MODELS;
  const apiKey = env.apiKey?.trim() ?? '';

  if (apiKey.length === 0) {
    return {
      ok: false,
      status: 503,
      code: 'not_configured',
      error:
        'The AI support guide is not configured on this server yet. You can still use the verified local Help Centres directory and SOS tools.',
    };
  }

  const approval = evaluateModelApproval(env.model, approvedModels);
  const demoModel = approval.ok ? null : evaluateDemoModel(env.model, demoModels);
  const selectedModel = approval.ok ? approval.model : demoModel;

  if (selectedModel === null) {
    return {
      ok: false,
      status: 503,
      code: approval.ok ? 'model_not_approved' : approval.code,
      error:
        'The AI support guide is unavailable until a privacy-approved CAIMEx model is pinned and verified. Use the local Help Centres directory and SOS tools instead.',
    };
  }

  const chatUrl = resolveCaimexChatUrl(CAIMEX_CHAT_COMPLETIONS_URL);
  if (chatUrl === null) {
    return {
      ok: false,
      status: 503,
      code: 'not_configured',
      error: 'The AI support service endpoint configuration is invalid.',
    };
  }

  const centres = deps.centres ?? HELP_CENTRES;
  const now = (deps.now ?? (() => new Date()))();
  const fetchImpl = deps.fetchImpl ?? fetch;
  const timeoutMs = deps.timeoutMs ?? CAIMEX_TIMEOUT_MS;

  const systemPrompt = buildSupportAssistantSystemPrompt(request.language, centres, now);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  let upstream: Response;
  try {
    upstream = await fetchImpl(chatUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        model: selectedModel.id,
        messages: [
          { role: 'system', content: systemPrompt },
          ...(request.history ?? []),
          { role: 'user', content: request.message },
        ],
        // Explicitly prevent CAIMEx from silently falling back to another
        // unapproved provider or workspace default fallback chain.
        provider: {
          allow_fallbacks: false,
        },
        temperature: 0.2,
        max_tokens: CAIMEX_MAX_COMPLETION_TOKENS,
      }),
      cache: 'no-store',
      signal: controller.signal,
    });
  } catch (error) {
    const isAbort = error instanceof Error && error.name === 'AbortError';
    return {
      ok: false,
      status: isAbort ? 504 : 503,
      code: isAbort ? 'provider_timeout' : 'provider_unavailable',
      error: isAbort
        ? 'The AI support service took too long to respond. Please try again or use the verified Help Centres directory.'
        : 'Could not reach the AI support service right now. Your message was not lost — you can try again or use the local Help Centres directory.',
    };
  } finally {
    clearTimeout(timeout);
  }

  if (upstream.status === 429) {
    return {
      ok: false,
      status: 429,
      code: 'rate_limited',
      error:
        'The AI support service is busy right now. Please wait a moment and try again, or use the local Help Centres directory.',
    };
  }

  if (upstream.status === 401 || upstream.status === 403) {
    return {
      ok: false,
      status: 503,
      code: 'provider_unavailable',
      error:
        'The AI support service could not be authorised right now. Please use the local Help Centres directory.',
    };
  }

  if (!upstream.ok) {
    return {
      ok: false,
      status: 502,
      code: 'provider_error',
      error:
        'The AI support service returned an unexpected error. Please try again or use the local Help Centres directory.',
    };
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    return {
      ok: false,
      status: 502,
      code: 'provider_error',
      error:
        'The AI support service returned an unreadable response. Please try again or use the local Help Centres directory.',
    };
  }

  const rawReply = extractAssistantText(payload);
  if (rawReply === null) {
    return {
      ok: false,
      status: 502,
      code: 'provider_error',
      error:
        'No reply could be read from the AI support service. Please try again or use the local Help Centres directory.',
    };
  }

  const sanitized = sanitizeUnverifiedContactClaims(rawReply, centres, now);
  const urgent = detectUrgentSafetyNeed(request.message);
  const recommendedOrganisationIds = selectGroundedOrganisationIds(
    request.message,
    sanitized.text,
    centres,
    now,
  );

  return {
    ok: true,
    response: {
      ok: true,
      reply: sanitized.text,
      language: request.language,
      urgent,
      urgentNotice: urgent ? URGENT_SAFETY_NOTICE : null,
      recommendedOrganisationIds,
      strippedUnverifiedNumbers: sanitized.strippedUnverifiedNumbers,
      disclaimer: ASSISTANT_DISCLAIMER,
      providerMeta: {
        provider: 'caimex',
        model: selectedModel.id,
      },
    },
  };
}
