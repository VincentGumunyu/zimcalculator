/**
 * Hardcoded demonstration phone numbers are intentionally excluded from
 * production builds.
 *
 * Emergency alerts must never pre-address a hardcoded test number in the
 * user interface. Any recipient used for testing must come from an explicit,
 * user-entered contact or a controlled test fixture.
 */
export const DEMO_MODE_ENABLED = false as const;
