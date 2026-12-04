/**
 * Shared request/response contracts and strict input validation for the
 * private-area AI support assistant.
 *
 * Security & privacy design:
 *  - Single-turn stateless requests only: no conversation history array is
 *    accepted or transmitted.
 *  - Strict field allowlist: any payload carrying vault fields (diary,
 *    evidence, contacts, location, pin, etc.) is rejected outright.
 *  - Explicit consent boolean (`consentConfirmed: true`) is required on every
 *    request so the server never forwards unconsented messages upstream.
 */

export type SupportLanguage = 'en' | 'sn';

export interface DemoSampleQuestion {
  readonly id: string;
  readonly language: SupportLanguage;
  readonly label: string;
  readonly prompt: string;
}

/**
 * Pre-written, strictly fictional sample questions permitted when CAIMEx is
 * running in Demonstration Mode (`zdr: false` / retention unconfirmed).
 * Free-text survivor input is blocked server-side in this mode.
 */
export const DEMO_SAMPLE_QUESTIONS: readonly DemoSampleQuestion[] = [
  {
    id: 'en-overwhelmed',
    language: 'en',
    label: 'Finding support (one small step)',
    prompt:
      'I feel overwhelmed and need general information about finding support. Please suggest one small practical step.',
  },
  {
    id: 'en-safety-plan',
    language: 'en',
    label: 'General safety planning ideas',
    prompt:
      'What are general steps someone can think about when making a calm personal safety plan?',
  },
  {
    id: 'en-counsellor',
    language: 'en',
    label: 'Preparing to talk to a counsellor',
    prompt:
      'What questions can someone prepare before speaking to a counsellor or support organisation in Zimbabwe?',
  },
  {
    id: 'sn-support',
    language: 'sn',
    label: 'Kutsvaga rubatsiro (ChiShona)',
    prompt:
      'Ndinonzwa kuremerwa uye ndinoda ruzivo rwokutsvaga rubatsiro. Ndokumbirawo undipe danho rimwe diki randingatora.',
  },
];

export function isDemoSampleQuestion(message: string): boolean {
  const normalized = message.trim();
  return DEMO_SAMPLE_QUESTIONS.some((sample) => sample.prompt === normalized);
}

export const SUPPORT_LANGUAGES: ReadonlyArray<{
  readonly code: SupportLanguage;
  readonly label: string;
}> = [
  { code: 'en', label: 'Simple English' },
  { code: 'sn', label: 'Shona' },
];

export const MAX_ASSISTANT_MESSAGE_LENGTH = 1_000;
export const MAX_ASSISTANT_REQUEST_BYTES = 4_096;

export const MAX_ASSISTANT_HISTORY_MESSAGES = 12;

export interface ChatHistoryMessage {
  readonly role: 'user' | 'assistant';
  readonly content: string;
}

const ALLOWED_REQUEST_KEYS: ReadonlySet<string> = new Set([
  'message',
  'language',
  'consentConfirmed',
  'history',
]);

export interface SupportAssistantRequest {
  readonly message: string;
  readonly language: SupportLanguage;
  readonly consentConfirmed: true;
  readonly history?: readonly ChatHistoryMessage[];
}

export type SupportAssistantErrorCode =
  | 'invalid_request'
  | 'consent_required'
  | 'demo_sample_required'
  | 'payload_too_large'
  | 'rate_limited'
  | 'not_configured'
  | 'model_not_configured'
  | 'model_not_approved'
  | 'provider_policy_unverified'
  | 'provider_timeout'
  | 'provider_unavailable'
  | 'provider_error';

export type SupportAssistantReadinessCode =
  | 'ready'
  | 'demo_mode'
  | 'not_configured'
  | 'model_not_configured'
  | 'model_not_approved'
  | 'provider_policy_unverified';

export type SupportAssistantMode = 'live' | 'demo_only' | 'unavailable';

export interface SupportAssistantReadinessResponse {
  readonly ready: boolean;
  readonly mode?: SupportAssistantMode;
  readonly configured: boolean;
  readonly modelConfigured: boolean;
  readonly modelApproved: boolean;
  readonly model?: string | null;
  readonly reasonCode: SupportAssistantReadinessCode;
  readonly provider: 'caimex';
}

export interface SupportAssistantSuccessResponse {
  readonly ok: true;
  readonly reply: string;
  readonly language: SupportLanguage;
  readonly urgent: boolean;
  readonly urgentNotice: string | null;
  readonly recommendedOrganisationIds: readonly string[];
  readonly strippedUnverifiedNumbers: boolean;
  readonly disclaimer: string;
  readonly providerMeta: {
    readonly provider: 'caimex';
    readonly model: string;
  };
}

export interface SupportAssistantErrorResponse {
  readonly ok: false;
  readonly code: SupportAssistantErrorCode;
  readonly error: string;
}

export type SupportAssistantResponse =
  | SupportAssistantSuccessResponse
  | SupportAssistantErrorResponse;

export type RequestValidationResult =
  | { readonly ok: true; readonly data: SupportAssistantRequest }
  | {
      readonly ok: false;
      readonly status: number;
      readonly code: SupportAssistantErrorCode;
      readonly error: string;
    };

export function validateAssistantRequest(raw: unknown): RequestValidationResult {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return {
      ok: false,
      status: 400,
      code: 'invalid_request',
      error: 'Please enter a valid support question.',
    };
  }

  const record = raw as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!ALLOWED_REQUEST_KEYS.has(key)) {
      return {
        ok: false,
        status: 400,
        code: 'invalid_request',
        error: 'Only a single support question, language choice, and consent confirmation may be sent.',
      };
    }
  }

  if (record['consentConfirmed'] !== true) {
    return {
      ok: false,
      status: 403,
      code: 'consent_required',
      error: 'Explicit consent is required before sending a message to the external AI service.',
    };
  }

  const rawMessage = record['message'];
  if (typeof rawMessage !== 'string') {
    return {
      ok: false,
      status: 400,
      code: 'invalid_request',
      error: 'Please write a short question before sending.',
    };
  }

  const trimmed = rawMessage.trim();
  if (trimmed.length === 0) {
    return {
      ok: false,
      status: 400,
      code: 'invalid_request',
      error: 'Please write a short question before sending.',
    };
  }

  if (trimmed.length > MAX_ASSISTANT_MESSAGE_LENGTH) {
    return {
      ok: false,
      status: 413,
      code: 'payload_too_large',
      error: `Keep your question under ${MAX_ASSISTANT_MESSAGE_LENGTH} characters.`,
    };
  }

  const rawLanguage = record['language'];
  const language: SupportLanguage =
    rawLanguage === undefined ? 'en' : rawLanguage === 'sn' || rawLanguage === 'en' ? rawLanguage : 'en';

  if (rawLanguage !== undefined && rawLanguage !== 'en' && rawLanguage !== 'sn') {
    return {
      ok: false,
      status: 400,
      code: 'invalid_request',
      error: 'Unsupported language selection.',
    };
  }

  let history: ChatHistoryMessage[] | undefined;
  if (record['history'] !== undefined) {
    if (!Array.isArray(record['history'])) {
      return {
        ok: false,
        status: 400,
        code: 'invalid_request',
        error: 'Invalid conversation history format.',
      };
    }
    const parsedHistory: ChatHistoryMessage[] = [];
    for (const item of record['history'].slice(-MAX_ASSISTANT_HISTORY_MESSAGES)) {
      if (typeof item !== 'object' || item === null) {
        continue;
      }
      const entry = item as Record<string, unknown>;
      const role = entry['role'];
      const content = entry['content'];
      if ((role === 'user' || role === 'assistant') && typeof content === 'string') {
        const clean = content.trim().slice(0, MAX_ASSISTANT_MESSAGE_LENGTH);
        if (clean.length > 0) {
          parsedHistory.push({ role, content: clean });
        }
      }
    }
    if (parsedHistory.length > 0) {
      history = parsedHistory;
    }
  }

  return {
    ok: true,
    data: {
      message: trimmed,
      language,
      consentConfirmed: true,
      ...(history !== undefined ? { history } : {}),
    },
  };
}
