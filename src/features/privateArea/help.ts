/**
 * Verified Zimbabwe support directory and map-search helpers.
 *
 * The directory lives in `helpCentres.json` and is imported at build time rather
 * than fetched over the network, so it remains available offline and inside the
 * service worker cache.
 *
 * Updating organisations, contact channels, withdrawals, or verification dates
 * only requires editing `helpCentres.json` — no application code changes are
 * needed.
 *
 * Safety invariant: actionable telephone, SMS, and website links are exposed
 * ONLY when an organisation AND the relevant contact/URL are verified, not
 * withdrawn, and not past their verification expiry date.
 */

import { normaliseNumber } from '@/features/emergency/types';
import directoryData from './helpCentres.json';

export type SupportVerificationStatus = 'verified' | 'pending_verification' | 'unverified';

export type SupportContactChannel = 'phone' | 'sms';

export interface SupportContact {
  readonly id: string;
  readonly channel: SupportContactChannel;
  readonly label: string;
  readonly value: string;
  readonly note: string | null;
  readonly verified: boolean;
  readonly withdrawn: boolean;
  readonly expiresAt: string | null;
}

export interface VerificationHistoryEntry {
  readonly date: string;
  readonly status: SupportVerificationStatus;
  readonly source: string;
  readonly notes: string;
}

export interface HelpCentre {
  readonly id: string;
  readonly name: string;
  /** Concise summary of services offered. */
  readonly description: string;
  readonly services: readonly string[];
  readonly contacts: readonly SupportContact[];
  readonly physicalAddress: string | null;
  readonly websiteUrl: string | null;
  readonly verificationStatus: SupportVerificationStatus;
  readonly sourceReference: string | null;
  readonly lastVerifiedAt: string | null;
  readonly expiresAt: string | null;
  readonly withdrawn: boolean;
  readonly verificationHistory: readonly VerificationHistoryEntry[];
  /** Primary verified phone number, or `null` when unavailable/unverified/expired. */
  readonly number: string | null;
  /** `true` only when the entry is verified, active, and has an actionable verified contact or website. */
  readonly verified: boolean;
}

export interface SupportDirectoryMetadata {
  readonly schemaVersion: number;
  readonly country: string;
  readonly updatedAt: string | null;
}

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const SUPPORT_NUMBER_CHARACTERS = /^[+()\d\s-]+$/;
const VALID_STATUSES: ReadonlySet<string> = new Set<SupportVerificationStatus>([
  'verified',
  'pending_verification',
  'unverified',
]);

function isNonEmptyText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE_PATTERN.test(value)) {
    return false;
  }
  const parsed = Date.parse(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed)) {
    return false;
  }
  return new Date(parsed).toISOString().slice(0, 10) === value;
}

/**
 * Accepts valid verified Zimbabwe support numbers: either a 3-digit national
 * short code (such as `116`) or a 7–15 digit local/international number.
 */
export function isDialableSupportNumber(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 24 || !SUPPORT_NUMBER_CHARACTERS.test(trimmed)) {
    return false;
  }
  const digits = trimmed.replace(/\D+/g, '');
  if (/^0+$/.test(digits)) {
    return false;
  }
  return digits.length === 3 || (digits.length >= 7 && digits.length <= 15);
}

/** Only `https:` URLs are accepted as actionable organisation website links. */
export function isSafeHttpsUrl(value: string): boolean {
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === 'https:' && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

/**
 * Returns `true` when an expiry date is malformed or strictly earlier than
 * today's UTC date (`now`). Missing (`null`) expiry dates are treated as
 * non-expiring.
 */
export function isVerificationExpired(
  expiresAt: string | null | undefined,
  now: Date = new Date(),
): boolean {
  if (expiresAt === null || expiresAt === undefined) {
    return false;
  }
  if (!isIsoDate(expiresAt)) {
    // Fail closed on corrupted expiry metadata.
    return true;
  }
  const todayUtc = now.toISOString().slice(0, 10);
  return expiresAt < todayUtc;
}

/** Builds a clean `sms:` link without pre-filling unsolicited message text. */
export function buildSupportSmsLink(number: string): string {
  return `sms:${normaliseNumber(number)}`;
}

/**
 * Effective verification status after checking withdrawal, expiry, and required
 * source/date provenance. An organisation claiming `'verified'` without a source
 * reference and verification date — or whose verification has expired — is
 * downgraded so it is never presented as a confirmed service.
 */
export function getEffectiveVerificationStatus(
  centre: Pick<
    HelpCentre,
    'verificationStatus' | 'sourceReference' | 'lastVerifiedAt' | 'expiresAt' | 'withdrawn'
  >,
  now: Date = new Date(),
): SupportVerificationStatus {
  if (centre.withdrawn) {
    return 'unverified';
  }
  if (centre.verificationStatus !== 'verified') {
    return centre.verificationStatus;
  }
  if (
    !isNonEmptyText(centre.sourceReference) ||
    !isIsoDate(centre.lastVerifiedAt) ||
    isVerificationExpired(centre.expiresAt, now)
  ) {
    return 'pending_verification';
  }
  return 'verified';
}

/**
 * Returns only verified, active, non-expired, dialable contact channels for an
 * organisation whose overall verification is currently valid.
 */
export function getActionableContacts(
  centre: HelpCentre,
  now: Date = new Date(),
): readonly SupportContact[] {
  if (getEffectiveVerificationStatus(centre, now) !== 'verified') {
    return [];
  }
  return centre.contacts.filter(
    (contact) =>
      contact.verified &&
      !contact.withdrawn &&
      !isVerificationExpired(contact.expiresAt, now) &&
      isDialableSupportNumber(contact.value),
  );
}

/**
 * Returns an actionable `https://` website URL only when the organisation's
 * verification is currently valid and the URL passes strict HTTPS validation.
 */
export function getActionableWebsite(
  centre: HelpCentre,
  now: Date = new Date(),
): string | null {
  if (getEffectiveVerificationStatus(centre, now) !== 'verified') {
    return null;
  }
  if (centre.websiteUrl === null || !isSafeHttpsUrl(centre.websiteUrl)) {
    return null;
  }
  return centre.websiteUrl.trim();
}

function parseContact(value: unknown): SupportContact | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const channel = record['channel'];
  if (
    !isNonEmptyText(record['id']) ||
    (channel !== 'phone' && channel !== 'sms') ||
    !isNonEmptyText(record['label']) ||
    !isNonEmptyText(record['value']) ||
    typeof record['verified'] !== 'boolean'
  ) {
    return null;
  }
  const note = isNonEmptyText(record['note']) ? record['note'].trim() : null;
  const withdrawn = record['withdrawn'] === true;
  const rawExpires = record['expiresAt'];
  const expiresAt = rawExpires === null || rawExpires === undefined
    ? null
    : typeof rawExpires === 'string'
      ? rawExpires.trim()
      : 'invalid';

  return {
    id: record['id'].trim(),
    channel,
    label: record['label'].trim(),
    value: record['value'].trim(),
    note,
    verified: record['verified'],
    withdrawn,
    expiresAt,
  };
}

function parseHistoryEntry(value: unknown): VerificationHistoryEntry | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const status = record['status'];
  if (
    !isIsoDate(record['date']) ||
    typeof status !== 'string' ||
    !VALID_STATUSES.has(status) ||
    !isNonEmptyText(record['source']) ||
    !isNonEmptyText(record['notes'])
  ) {
    return null;
  }
  return {
    date: record['date'],
    status: status as SupportVerificationStatus,
    source: record['source'].trim(),
    notes: record['notes'].trim(),
  };
}

function parseOrganisation(value: unknown, now: Date): HelpCentre | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (
    !isNonEmptyText(record['id']) ||
    !isNonEmptyText(record['name']) ||
    !isNonEmptyText(record['description'])
  ) {
    return null;
  }

  const rawStatus = record['verificationStatus'];
  if (typeof rawStatus !== 'string' || !VALID_STATUSES.has(rawStatus)) {
    return null;
  }

  const withdrawn = record['withdrawn'] === true;
  if (withdrawn) {
    // Withdrawn organisations remain in JSON audit history but are excluded
    // from the active support directory.
    return null;
  }

  const services = Array.isArray(record['services'])
    ? record['services'].filter(isNonEmptyText).map((s) => s.trim())
    : [];

  const contacts = Array.isArray(record['contacts'])
    ? record['contacts']
        .map(parseContact)
        .filter((contact): contact is SupportContact => contact !== null)
    : [];

  const verificationHistory = Array.isArray(record['verificationHistory'])
    ? record['verificationHistory']
        .map(parseHistoryEntry)
        .filter((entry): entry is VerificationHistoryEntry => entry !== null)
    : [];

  const physicalAddress = isNonEmptyText(record['physicalAddress'])
    ? record['physicalAddress'].trim()
    : null;
  const websiteUrl = isNonEmptyText(record['websiteUrl']) ? record['websiteUrl'].trim() : null;
  const sourceReference = isNonEmptyText(record['sourceReference'])
    ? record['sourceReference'].trim()
    : null;
  const lastVerifiedAt = isIsoDate(record['lastVerifiedAt']) ? record['lastVerifiedAt'] : null;
  const rawExpires = record['expiresAt'];
  const expiresAt = rawExpires === null || rawExpires === undefined
    ? null
    : typeof rawExpires === 'string'
      ? rawExpires.trim()
      : 'invalid';

  const draft: HelpCentre = {
    id: record['id'].trim(),
    name: record['name'].trim(),
    description: record['description'].trim(),
    services,
    contacts,
    physicalAddress,
    websiteUrl,
    verificationStatus: rawStatus as SupportVerificationStatus,
    sourceReference,
    lastVerifiedAt,
    expiresAt,
    withdrawn: false,
    verificationHistory,
    number: null,
    verified: false,
  };

  const effectiveStatus = getEffectiveVerificationStatus(draft, now);
  const actionableContacts = getActionableContacts(draft, now);
  const primaryPhone =
    actionableContacts.find((contact) => contact.channel === 'phone')?.value ?? null;
  const hasVerifiedAddressOrWeb =
    effectiveStatus === 'verified' &&
    (getActionableWebsite(draft, now) !== null || physicalAddress !== null);
  const isActionablyVerified =
    effectiveStatus === 'verified' && (actionableContacts.length > 0 || hasVerifiedAddressOrWeb);

  return {
    ...draft,
    number: primaryPhone,
    verified: isActionablyVerified,
  };
}

/**
 * Validates and normalises a raw support directory JSON payload into active
 * `HelpCentre` records. Accepts either the versioned directory object
 * `{ schemaVersion, organisations }` or a plain array for testing.
 */
export function parseHelpCentres(raw: unknown, now: Date = new Date()): readonly HelpCentre[] {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === 'object' &&
        raw !== null &&
        Array.isArray((raw as Record<string, unknown>)['organisations'])
      ? ((raw as Record<string, unknown>)['organisations'] as readonly unknown[])
      : [];

  const seenIds = new Set<string>();
  const parsed: HelpCentre[] = [];

  for (const item of list) {
    const centre = parseOrganisation(item, now);
    if (centre === null || seenIds.has(centre.id)) {
      continue;
    }
    seenIds.add(centre.id);
    parsed.push(centre);
  }

  return parsed;
}

export const SUPPORT_DIRECTORY_METADATA: SupportDirectoryMetadata = {
  schemaVersion:
    typeof directoryData === 'object' &&
    directoryData !== null &&
    typeof directoryData.schemaVersion === 'number'
      ? directoryData.schemaVersion
      : 1,
  country:
    typeof directoryData === 'object' &&
    directoryData !== null &&
    isNonEmptyText(directoryData.country)
      ? directoryData.country
      : 'Zimbabwe',
  updatedAt:
    typeof directoryData === 'object' &&
    directoryData !== null &&
    isIsoDate(directoryData.updatedAt)
      ? directoryData.updatedAt
      : null,
};

export const HELP_CENTRES: readonly HelpCentre[] = parseHelpCentres(directoryData);

/** Shown when the device cannot reach the map service. */
export const OFFLINE_MAPS_NOTICE = 'You need an internet connection to load maps.';

/** What "Find Nearby Help" looks for. One place to change it. */
export const NEARBY_MAPS_QUERY = 'police station';

/**
 * How long a map app is given to take the `geo:` link before the Maps website
 * is opened instead. Long enough for a cold app to come to the front, short
 * enough that a device without one is not left waiting.
 */
export const MAPS_FALLBACK_MS = 1_200;

/** `geo:` and the Maps API spell a space as `+`; `encodeURIComponent` writes `%20`. */
function encodeQuery(query: string): string {
  return encodeURIComponent(query.trim()).replace(/%20/g, '+');
}

/**
 * Validates finite real-world coordinates returned by browser geolocation.
 * Rejects NaN, out-of-range values, and synthetic (0, 0) null-island defaults.
 */
export function isValidCoordinates(latitude: number, longitude: number): boolean {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return false;
  }
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    return false;
  }
  if (latitude === 0 && longitude === 0) {
    return false;
  }
  return true;
}

/**
 * Builds a native `geo:` search URI centered on actual user-approved coordinates.
 * Returns `null` if coordinates are invalid so fake `geo:0,0` links can never be emitted.
 */
export function buildNearbyGeoLink(
  latitude: number,
  longitude: number,
  query: string = NEARBY_MAPS_QUERY,
): string | null {
  if (!isValidCoordinates(latitude, longitude)) {
    return null;
  }
  const lat = latitude.toFixed(5);
  const lng = longitude.toFixed(5);
  return `geo:${lat},${lng}?q=${encodeQuery(query)}`;
}

/**
 * Builds a Maps website link centered on actual user-approved coordinates for
 * devices without a native map app. Returns `null` for invalid coordinates.
 */
export function buildNearbyMapsLink(
  latitude: number,
  longitude: number,
  query: string = NEARBY_MAPS_QUERY,
): string | null {
  if (!isValidCoordinates(latitude, longitude)) {
    return null;
  }
  const lat = latitude.toFixed(5);
  const lng = longitude.toFixed(5);
  return `https://www.google.com/maps/search/${encodeQuery(query)}/@${lat},${lng},14z`;
}

/**
 * Manual map search without device location coordinates — used when the user
 * prefers not to share browser location or when permission is denied/unavailable.
 */
export function buildManualMapsSearchLink(
  area: string = '',
  query: string = NEARBY_MAPS_QUERY,
): string {
  const cleanArea = area.trim().slice(0, 80);
  const searchTerms =
    cleanArea.length > 0 ? `${query.trim()} ${cleanArea} Zimbabwe` : `${query.trim()} Zimbabwe`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeQuery(searchTerms)}`;
}

/**
 * True only when the browser says there is no connection.
 *
 * The check is made when the link is pressed, not when the screen opens: a
 * phone that has lost signal while the screen was open is still offline.
 */
export function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/** Hands a URI to the device. */
export function goToUri(uri: string): void {
  try {
    window.location.href = uri;
  } catch {
    // A device that refuses the link leaves the page where it is. The caller
    // says so rather than pretending a map opened.
  }
}

/**
 * Watches a real-coordinate `geo:` link that has just been handed over, and
 * crosses to the supplied Maps website fallback URL when no native map app
 * claimed the intent.
 */
export function scheduleMapsFallback(
  fallbackUrl: string,
  goTo: (uri: string) => void = goToUri,
): () => void {
  const timer = window.setTimeout(() => {
    if (document.visibilityState !== 'hidden') {
      goTo(fallbackUrl);
    }
  }, MAPS_FALLBACK_MS);
  return () => window.clearTimeout(timer);
}
