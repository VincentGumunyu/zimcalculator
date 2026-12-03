/**
 * Shared primitives for every zimCalculator record.
 *
 * Design rules that apply to all locally persisted records:
 *  - Records carry a stable `id`, `schemaVersion`, `createdAt` and `updatedAt`
 *    so migrations can be written and record age is known.
 *  - Anything sensitive (notes, evidence, contacts, precise location) is never
 *    part of a metadata type. Those records hold an opaque encrypted payload
 *    reference instead; see `EncryptedPayload`.
 *  - Timestamps are ISO-8601 strings in UTC, generated on the device.
 */

/** Current schema version for locally persisted records. Bump on migration. */
export const SCHEMA_VERSION = 1;

/** Interface languages the UI is architected for (section 6E). */
export type SupportedLanguage = 'en' | 'sn' | 'nd';

/** Appearance preference. `system` follows the operating system setting. */
export type ThemePreference = 'system' | 'light' | 'dark';

/**
 * Angle unit the trigonometric functions work in.
 *
 * `deg` is the default because that is what a phone calculator shows by
 * default, and `rad` is what engineering work needs.
 */
export type AngleMode = 'deg' | 'rad';
