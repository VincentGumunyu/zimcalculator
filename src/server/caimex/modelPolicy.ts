/**
 * Fail-closed CAIMEx model approval and privacy policy enforcement.
 *
 * Why this exists:
 *  - Dynamic routing (`caimex/auto`, `auto`, `openrouter/auto`) ignores
 *    provider constraints and can route sensitive survivor messages to
 *    unapproved providers or models without zero data retention.
 *  - Downstream model `zdr: true` alone does NOT prove that the CAIMEx gateway
 *    itself retains zero prompt/response data; gateway retention must be
 *    verified separately before approving a model for live survivor traffic.
 *
 * Shipped default: `APPROVED_CAIMEX_MODELS` is intentionally EMPTY until a
 * specific model from `GET https://api.caimex.ai/v1/models?kind=chat` AND
 * CAIMEx gateway-level retention terms have been directly verified.
 */

export interface ApprovedCaimexModel {
  /** Exact non-router model ID from `GET https://api.caimex.ai/v1/models?kind=chat`. */
  readonly id: string;
  /** Downstream endpoint Zero Data Retention flag (`zdr` in CAIMEx catalog). Must be `true`. */
  readonly zdr: boolean;
  /** Downstream training permission (`may_train` in CAIMEx catalog). Must be `false`. */
  readonly mayTrain: boolean;
  /** Documented retention window in days (`data_retention_days`). Must be `0`. */
  readonly dataRetentionDays: number | null;
  /** Verified hosting country ISO code or name (`hosting_country`). */
  readonly hostingCountry: string | null;
  /** Verified hosting region (`hosting_region`). */
  readonly hostingRegion: string | null;
  /**
   * Explicit confirmation that CAIMEx gateway-level prompt/response retention
   * and logging policies have been independently verified with Cassava AI / Econet.
   */
  readonly gatewayRetentionVerified: boolean;
  /** ISO YYYY-MM-DD date when the model policy was verified. */
  readonly approvedAt: string;
  /** Audit reference (e.g., `/v1/models` snapshot + Cassava AI written confirmation). */
  readonly sourceReference: string;
}

export interface CaimexCatalogModelEntry {
  readonly id?: unknown;
  readonly zdr?: unknown;
  readonly may_train?: unknown;
  readonly data_retention_days?: unknown;
  readonly hosting_country?: unknown;
  readonly hosting_region?: unknown;
}

export type ModelApprovalFailureCode =
  | 'model_not_configured'
  | 'model_not_approved'
  | 'provider_policy_unverified';

export type ModelApprovalResult =
  | { readonly ok: true; readonly model: ApprovedCaimexModel }
  | {
      readonly ok: false;
      readonly code: ModelApprovalFailureCode;
      readonly reason: string;
    };

const SAFE_MODEL_ID_PATTERN = /^[a-zA-Z0-9._:/-]{1,120}$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Known CAIMEx / OpenRouter dynamic routing aliases forbidden for sensitive GBV chats. */
const FORBIDDEN_DYNAMIC_ROUTERS: ReadonlySet<string> = new Set([
  'caimex/auto',
  'auto',
  'openrouter/auto',
]);

/**
 * Explicitly approved CAIMEx models for live survivor support conversations.
 *
 * Kept intentionally empty until a real model ID from `/v1/models?kind=chat`
 * and CAIMEx gateway-level data retention policies are verified directly.
 */
export const APPROVED_CAIMEX_MODELS: readonly ApprovedCaimexModel[] = [];

/**
 * Tested CAIMEx models permitted ONLY for Demonstration Mode (pre-written
 * fictional sample questions; unrestricted survivor free-text is blocked).
 *
 * Verified via `GET https://api.caimex.ai/v1/models?kind=chat` on 2026-12-04:
 * `deepseek-v4-flash` reports `zdr: false`, `may_train: false`,
 * `data_retention_days: null`, `hosting_country: "ZW"`, `hosting_region: null`.
 * Gateway-level retention remains unverified.
 */
export const DEMO_CAIMEX_MODELS: readonly ApprovedCaimexModel[] = [
  {
    id: 'deepseek-v4-flash',
    zdr: false,
    mayTrain: false,
    dataRetentionDays: null,
    hostingCountry: 'ZW',
    hostingRegion: null,
    gatewayRetentionVerified: false,
    approvedAt: '2026-12-04',
    sourceReference:
      'Live /v1/models?kind=chat check (2026-12-04): zdr=false, retention=null (demo-only).',
  },
];

export function evaluateDemoModel(
  rawModel: string | undefined,
  demoModels: readonly ApprovedCaimexModel[] = DEMO_CAIMEX_MODELS,
): ApprovedCaimexModel | null {
  const trimmed = rawModel?.trim() ?? '';
  if (trimmed.length === 0 || !SAFE_MODEL_ID_PATTERN.test(trimmed) || isDynamicRouterModel(trimmed)) {
    return null;
  }
  return demoModels.find((entry) => entry.id.trim() === trimmed) ?? null;
}

export function isDynamicRouterModel(modelId: string): boolean {
  const normalized = modelId.trim().toLowerCase();
  return FORBIDDEN_DYNAMIC_ROUTERS.has(normalized) || normalized.endsWith('/auto');
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Validates that an `ApprovedCaimexModel` record satisfies every required
 * privacy guarantee. Fails closed on missing, unknown, or non-compliant fields.
 */
export function hasVerifiedPrivacyPolicy(model: ApprovedCaimexModel): boolean {
  return (
    isNonEmptyString(model.id) &&
    SAFE_MODEL_ID_PATTERN.test(model.id.trim()) &&
    !isDynamicRouterModel(model.id) &&
    model.zdr === true &&
    model.mayTrain === false &&
    model.dataRetentionDays === 0 &&
    isNonEmptyString(model.hostingCountry) &&
    isNonEmptyString(model.hostingRegion) &&
    model.gatewayRetentionVerified === true &&
    ISO_DATE_PATTERN.test(model.approvedAt) &&
    isNonEmptyString(model.sourceReference)
  );
}

/**
 * Evaluates a live entry from `GET https://api.caimex.ai/v1/models?kind=chat`
 * against the application's minimum downstream privacy requirements.
 */
export function evaluateCatalogModelCompliance(entry: CaimexCatalogModelEntry): {
  readonly compliant: boolean;
  readonly issues: readonly string[];
} {
  const issues: string[] = [];
  if (!isNonEmptyString(entry.id) || isDynamicRouterModel(entry.id)) {
    issues.push('Model identifier is missing or uses forbidden dynamic routing.');
  }
  if (entry.zdr !== true) {
    issues.push('Model does not confirm zdr: true (Zero Data Retention).');
  }
  if (entry.may_train !== false) {
    issues.push('Model does not confirm may_train: false.');
  }
  if (entry.data_retention_days !== 0) {
    issues.push('Model does not confirm data_retention_days: 0.');
  }
  if (!isNonEmptyString(entry.hosting_country)) {
    issues.push('Model hosting_country is unknown.');
  }
  if (!isNonEmptyString(entry.hosting_region)) {
    issues.push('Model hosting_region is unknown.');
  }
  return { compliant: issues.length === 0, issues };
}

/**
 * Fail-closed model approval gate enforced before any CAIMEx API call.
 */
export function evaluateModelApproval(
  rawModel: string | undefined,
  approvedModels: readonly ApprovedCaimexModel[] = APPROVED_CAIMEX_MODELS,
): ModelApprovalResult {
  const trimmed = rawModel?.trim() ?? '';
  if (trimmed.length === 0) {
    return {
      ok: false,
      code: 'model_not_configured',
      reason:
        'An explicit pinned CAIMEX_MODEL must be configured before the AI Support Guide can be used.',
    };
  }

  if (!SAFE_MODEL_ID_PATTERN.test(trimmed)) {
    return {
      ok: false,
      code: 'model_not_approved',
      reason: 'The configured CAIMEx model identifier is not valid.',
    };
  }

  if (isDynamicRouterModel(trimmed)) {
    return {
      ok: false,
      code: 'model_not_approved',
      reason:
        'Dynamic routing (such as caimex/auto) is disabled for sensitive support conversations. Pin an explicitly approved model instead.',
    };
  }

  const matched = approvedModels.find((entry) => entry.id.trim() === trimmed);
  if (matched === undefined) {
    return {
      ok: false,
      code: 'model_not_approved',
      reason:
        'The configured CAIMEx model has not been approved for sensitive support conversations.',
    };
  }

  if (!hasVerifiedPrivacyPolicy(matched)) {
    return {
      ok: false,
      code: 'provider_policy_unverified',
      reason:
        'The configured CAIMEx model does not meet required privacy and data-retention verification checks.',
    };
  }

  return { ok: true, model: matched };
}
