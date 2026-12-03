import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  HELP_CENTRES,
  MAPS_FALLBACK_MS,
  NEARBY_MAPS_QUERY,
  SUPPORT_DIRECTORY_METADATA,
  buildManualMapsSearchLink,
  buildNearbyGeoLink,
  buildNearbyMapsLink,
  buildSupportSmsLink,
  getActionableContacts,
  getActionableWebsite,
  getEffectiveVerificationStatus,
  isDialableSupportNumber,
  isOffline,
  isSafeHttpsUrl,
  isValidCoordinates,
  isVerificationExpired,
  parseHelpCentres,
  scheduleMapsFallback,
} from '@/features/privateArea';

/**
 * Verified Zimbabwe support directory, validation rules, and map-search helpers.
 */

afterEach(() => {
  vi.useRealTimers();
});

describe('help centre directory', () => {
  it('ships valid Zimbabwe support directory metadata and unique verified/pending entries', () => {
    expect(SUPPORT_DIRECTORY_METADATA.schemaVersion).toBe(1);
    expect(SUPPORT_DIRECTORY_METADATA.country).toBe('Zimbabwe');
    expect(SUPPORT_DIRECTORY_METADATA.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(HELP_CENTRES.length).toBeGreaterThanOrEqual(5);

    const ids = HELP_CENTRES.map((centre) => centre.id);
    expect(new Set(ids).size).toBe(ids.length);

    const verifiedEntries = HELP_CENTRES.filter((centre) => centre.verified);
    const pendingEntries = HELP_CENTRES.filter(
      (centre) => centre.verificationStatus === 'pending_verification',
    );
    expect(verifiedEntries.length).toBeGreaterThanOrEqual(4);
    expect(pendingEntries.length).toBeGreaterThanOrEqual(1);

    for (const centre of HELP_CENTRES) {
      expect(centre.name.trim()).not.toBe('');
      expect(centre.description.trim()).not.toBe('');
      expect(centre.verificationHistory.length).toBeGreaterThan(0);

      if (centre.verified) {
        expect(centre.verificationStatus).toBe('verified');
        expect(centre.sourceReference).not.toBeNull();
        expect(centre.lastVerifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(centre.number).not.toBeNull();
        expect(isDialableSupportNumber(centre.number!)).toBe(true);
        if (centre.websiteUrl !== null) {
          expect(isSafeHttpsUrl(centre.websiteUrl)).toBe(true);
        }
      } else {
        expect(centre.number).toBeNull();
        expect(getActionableContacts(centre)).toEqual([]);
        expect(getActionableWebsite(centre)).toBeNull();
      }
    }
  });

  it('validates support numbers and strict https website URLs', () => {
    expect(isDialableSupportNumber('116')).toBe(true);
    expect(isDialableSupportNumber('08080074')).toBe(true);
    expect(isDialableSupportNumber('+263 242 706284')).toBe(true);

    expect(isDialableSupportNumber('')).toBe(false);
    expect(isDialableSupportNumber('12')).toBe(false);
    expect(isDialableSupportNumber('000000000')).toBe(false);
    expect(isDialableSupportNumber('call-now')).toBe(false);

    expect(isSafeHttpsUrl('https://musasa.co.zw')).toBe(true);
    expect(isSafeHttpsUrl('http://musasa.co.zw')).toBe(false);
    expect(isSafeHttpsUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeHttpsUrl('not a url')).toBe(false);

    expect(buildSupportSmsLink('+263 775 672 770')).toBe('sms:+263775672770');
  });

  it('suppresses actionable contacts and websites for unverified, pending, missing-provenance, or expired entries', () => {
    const referenceDate = new Date('2026-12-03T12:00:00.000Z');
    const parsed = parseHelpCentres(
      {
        schemaVersion: 1,
        organisations: [
          {
            id: 'unverified-with-raw-number',
            name: 'Unverified Org',
            description: 'Not yet confirmed.',
            services: ['Counselling'],
            contacts: [
              {
                id: 'raw-1',
                channel: 'phone',
                label: 'Unconfirmed line',
                value: '+263 77 123 4567',
                verified: true,
              },
            ],
            websiteUrl: 'https://example.org',
            verificationStatus: 'unverified',
            sourceReference: null,
            lastVerifiedAt: null,
            expiresAt: null,
          },
          {
            id: 'missing-source',
            name: 'Claimed Verified Without Source',
            description: 'Missing provenance metadata.',
            contacts: [
              {
                id: 'no-src-1',
                channel: 'phone',
                label: 'Main',
                value: '08080074',
                verified: true,
              },
            ],
            websiteUrl: 'https://example.org',
            verificationStatus: 'verified',
            sourceReference: null,
            lastVerifiedAt: '2026-12-03',
            expiresAt: '2027-06-03',
          },
          {
            id: 'expired-org',
            name: 'Expired Service',
            description: 'Past review expiry.',
            contacts: [
              {
                id: 'exp-1',
                channel: 'phone',
                label: 'Old helpline',
                value: '08080074',
                verified: true,
                expiresAt: '2026-11-01',
              },
            ],
            websiteUrl: 'https://example.org',
            verificationStatus: 'verified',
            sourceReference: 'Old audit',
            lastVerifiedAt: '2025-11-01',
            expiresAt: '2026-11-01',
          },
          {
            id: 'withdrawn-org',
            name: 'Closed Service',
            description: 'No longer operating.',
            contacts: [],
            verificationStatus: 'verified',
            sourceReference: 'Closure notice',
            lastVerifiedAt: '2026-01-01',
            expiresAt: null,
            withdrawn: true,
          },
          {
            id: 'mixed-contacts',
            name: 'Active Verified Org',
            description: 'Has active, withdrawn, expired, and invalid channels.',
            contacts: [
              {
                id: 'active-phone',
                channel: 'phone',
                label: 'Active Helpline',
                value: '08080074',
                verified: true,
                withdrawn: false,
                expiresAt: '2027-06-03',
              },
              {
                id: 'active-sms',
                channel: 'sms',
                label: 'Active SMS',
                value: '+263 77 123 4567',
                verified: true,
                withdrawn: false,
                expiresAt: '2027-06-03',
              },
              {
                id: 'withdrawn-phone',
                channel: 'phone',
                label: 'Retired Number',
                value: '08010074',
                verified: true,
                withdrawn: true,
                expiresAt: '2027-06-03',
              },
              {
                id: 'expired-phone',
                channel: 'phone',
                label: 'Expired Number',
                value: '08080131',
                verified: true,
                withdrawn: false,
                expiresAt: '2026-01-01',
              },
              {
                id: 'invalid-phone',
                channel: 'phone',
                label: 'Corrupt Number',
                value: '000000000',
                verified: true,
                withdrawn: false,
                expiresAt: '2027-06-03',
              },
            ],
            websiteUrl: 'http://insecure.example.org',
            verificationStatus: 'verified',
            sourceReference: 'Official directory',
            lastVerifiedAt: '2026-12-03',
            expiresAt: '2027-06-03',
          },
        ],
      },
      referenceDate,
    );

    // Withdrawn organisation is excluded from active directory.
    expect(parsed.map((item) => item.id)).toEqual([
      'unverified-with-raw-number',
      'missing-source',
      'expired-org',
      'mixed-contacts',
    ]);

    const unverified = parsed[0]!;
    expect(unverified.verified).toBe(false);
    expect(getActionableContacts(unverified, referenceDate)).toEqual([]);
    expect(getActionableWebsite(unverified, referenceDate)).toBeNull();

    const missingSource = parsed[1]!;
    expect(getEffectiveVerificationStatus(missingSource, referenceDate)).toBe(
      'pending_verification',
    );
    expect(getActionableContacts(missingSource, referenceDate)).toEqual([]);

    const expired = parsed[2]!;
    expect(isVerificationExpired(expired.expiresAt, referenceDate)).toBe(true);
    expect(getEffectiveVerificationStatus(expired, referenceDate)).toBe('pending_verification');
    expect(getActionableContacts(expired, referenceDate)).toEqual([]);
    expect(getActionableWebsite(expired, referenceDate)).toBeNull();

    const mixed = parsed[3]!;
    expect(mixed.verified).toBe(true);
    expect(getActionableContacts(mixed, referenceDate).map((c) => c.id)).toEqual([
      'active-phone',
      'active-sms',
    ]);
    // Non-HTTPS website is rejected even on an otherwise verified organisation.
    expect(getActionableWebsite(mixed, referenceDate)).toBeNull();
  });

  it('fails closed on malformed expiry dates', () => {
    const now = new Date('2026-12-03T12:00:00.000Z');
    expect(isVerificationExpired(null, now)).toBe(false);
    expect(isVerificationExpired('2027-06-03', now)).toBe(false);
    expect(isVerificationExpired('2026-12-02', now)).toBe(true);
    expect(isVerificationExpired('not-a-date', now)).toBe(true);
    expect(isVerificationExpired('2026-02-31', now)).toBe(true);
  });
});

describe('map links', () => {
  it('rejects fake (0, 0) and invalid coordinates while building real-coordinate links', () => {
    expect(isValidCoordinates(0, 0)).toBe(false);
    expect(isValidCoordinates(Number.NaN, 31)).toBe(false);
    expect(isValidCoordinates(95, 31)).toBe(false);
    expect(isValidCoordinates(-17.82922, 31.05396)).toBe(true);

    expect(buildNearbyGeoLink(0, 0, NEARBY_MAPS_QUERY)).toBeNull();
    expect(buildNearbyMapsLink(0, 0, NEARBY_MAPS_QUERY)).toBeNull();

    expect(buildNearbyGeoLink(-17.82922, 31.05396, NEARBY_MAPS_QUERY)).toBe(
      'geo:-17.82922,31.05396?q=police+station',
    );
    expect(buildNearbyMapsLink(-17.82922, 31.05396, NEARBY_MAPS_QUERY)).toBe(
      'https://www.google.com/maps/search/police+station/@-17.82922,31.05396,14z',
    );
  });

  it('builds honest manual search links without coordinates when permission is denied or skipped', () => {
    expect(buildManualMapsSearchLink('', NEARBY_MAPS_QUERY)).toBe(
      'https://www.google.com/maps/search/?api=1&query=police+station+Zimbabwe',
    );
    expect(buildManualMapsSearchLink('Harare', NEARBY_MAPS_QUERY)).toBe(
      'https://www.google.com/maps/search/?api=1&query=police+station+Harare+Zimbabwe',
    );
    expect(buildManualMapsSearchLink('Bulawayo & CBD', 'shelter & clinic')).toBe(
      'https://www.google.com/maps/search/?api=1&query=shelter+%26+clinic+Bulawayo+%26+CBD+Zimbabwe',
    );
  });
});

describe('isOffline', () => {
  it('says nothing is wrong while the browser reports a connection', () => {
    expect(isOffline()).toBe(false);
  });

  it('believes the browser when it reports none', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    expect(isOffline()).toBe(true);
  });
});

describe('scheduleMapsFallback', () => {
  const realFallbackUrl = 'https://www.google.com/maps/search/police+station/@-17.82922,31.05396,14z';

  it('crosses to the website only after the map app has had its moment', () => {
    vi.useFakeTimers();
    const goTo = vi.fn();

    scheduleMapsFallback(realFallbackUrl, goTo);
    expect(goTo).not.toHaveBeenCalled();

    vi.advanceTimersByTime(MAPS_FALLBACK_MS);

    expect(goTo).toHaveBeenCalledTimes(1);
    expect(goTo).toHaveBeenCalledWith(realFallbackUrl);
  });

  it('stays out of the way when a map app took the link', () => {
    vi.useFakeTimers();
    const goTo = vi.fn();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');

    scheduleMapsFallback(realFallbackUrl, goTo);
    vi.advanceTimersByTime(MAPS_FALLBACK_MS);

    expect(goTo).not.toHaveBeenCalled();
  });

  it('can be called off, so a fallback cannot land after the screen is gone', () => {
    vi.useFakeTimers();
    const goTo = vi.fn();

    const cancel = scheduleMapsFallback(realFallbackUrl, goTo);
    cancel();
    vi.advanceTimersByTime(MAPS_FALLBACK_MS * 2);

    expect(goTo).not.toHaveBeenCalled();
  });
});
