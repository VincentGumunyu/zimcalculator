'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { Card, CardHeading } from '@/components/ui/Card';
import { LocationIcon, PhoneIcon } from '@/components/ui/icons';
import { buildTelLink, requestLocation } from '@/features/emergency';
import {
  HELP_CENTRES,
  NEARBY_MAPS_QUERY,
  OFFLINE_MAPS_NOTICE,
  SUPPORT_DIRECTORY_METADATA,
  buildManualMapsSearchLink,
  buildNearbyGeoLink,
  buildNearbyMapsLink,
  buildSupportSmsLink,
  getActionableContacts,
  getActionableWebsite,
  getEffectiveVerificationStatus,
  isOffline,
  isVerificationExpired,
  scheduleMapsFallback,
  type HelpCentre,
  type SupportContact,
  type SupportVerificationStatus,
} from '@/features/privateArea';
import { VaultPanel } from './VaultPanel';

/**
 * Verified Zimbabwe support directory.
 *
 * Bundled locally via `helpCentres.json` so the directory works offline without
 * fetching private user state or making network requests. Actionable telephone,
 * SMS, and website links are rendered ONLY when the organisation and contact
 * details have passed verification and have not expired or been withdrawn.
 *
 * Nearby police-station search NEVER uses fake coordinates (such as `geo:0,0`).
 * Browser location is requested ONLY after the user explicitly clicks
 * "Find Nearby Police Station" and is held transiently in memory solely to
 * build a real-coordinate map hand-off — never saved, never shared with
 * contacts, and never sent to CAIMEx. When permission is denied or unavailable,
 * a manual area search alternative is provided.
 */

type DirectoryFilter = 'all' | 'verified';

interface ReadyNearbyMap {
  readonly geoHref: string;
  readonly mapsHref: string;
  readonly coordsLabel: string;
}

const NEARBY_LOCATION_TIMEOUT_MS = 8_000;

const STATUS_BADGE_LABELS: Record<SupportVerificationStatus, string> = {
  verified: 'Verified',
  pending_verification: 'Pending verification',
  unverified: 'Unverified',
};

const STATUS_BADGE_CLASSES: Record<SupportVerificationStatus, string> = {
  verified: 'shrink-0 rounded-full bg-app-primary-soft px-2.5 py-0.5 text-xs font-medium text-app-primary',
  pending_verification:
    'shrink-0 rounded-full bg-app-surface-muted px-2.5 py-0.5 text-xs font-medium text-app-secondary',
  unverified:
    'shrink-0 rounded-full bg-app-danger-soft px-2.5 py-0.5 text-xs font-medium text-app-danger',
};

export interface HelpCentresScreenProps {
  readonly onBack: () => void;
  readonly onLock: () => void;
}

function ContactActionLink({
  centreName,
  contact,
  isPrimaryPhone,
  centreId,
}: {
  readonly centreName: string;
  readonly contact: SupportContact;
  readonly isPrimaryPhone: boolean;
  readonly centreId: string;
}) {
  const isSms = contact.channel === 'sms';
  const href = isSms ? buildSupportSmsLink(contact.value) : buildTelLink(contact.value);
  const ariaLabel = isSms
    ? `Send SMS to ${centreName} (${contact.label}) on ${contact.value}`
    : `Call ${centreName} (${contact.label}) on ${contact.value}`;

  return (
    <a
      href={href}
      aria-label={ariaLabel}
      data-testid={isPrimaryPhone ? `help-call-${centreId}` : `help-contact-${contact.id}`}
      className="flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border border-app-border bg-app-surface-muted px-4 py-2.5 transition-colors hover:bg-app-surface"
    >
      <span className="flex min-w-0 flex-col text-left">
        <span className="text-xs font-medium text-app-secondary">{contact.label}</span>
        <span className="text-base font-bold tabular-nums text-app-text">{contact.value}</span>
        {contact.note === null ? null : (
          <span className="text-xs text-app-secondary">{contact.note}</span>
        )}
      </span>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-app-primary text-xs font-semibold text-app-primary-on">
        {isSms ? 'SMS' : <PhoneIcon className="h-5 w-5" />}
      </span>
    </a>
  );
}

function HelpCentreCard({ centre, now }: { readonly centre: HelpCentre; readonly now: Date }) {
  const effectiveStatus = getEffectiveVerificationStatus(centre, now);
  const actionableContacts = getActionableContacts(centre, now);
  const actionableWebsite = getActionableWebsite(centre, now);
  const expired =
    centre.verificationStatus === 'verified' && isVerificationExpired(centre.expiresAt, now);
  const firstPhoneId =
    actionableContacts.find((contact) => contact.channel === 'phone')?.id ?? null;

  return (
    <Card>
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-base font-semibold text-app-text">{centre.name}</h3>
        <span
          data-testid={`help-status-${centre.id}`}
          className={STATUS_BADGE_CLASSES[effectiveStatus]}
        >
          {STATUS_BADGE_LABELS[effectiveStatus]}
        </span>
      </div>

      <p className="pt-1.5 text-sm text-app-secondary">{centre.description}</p>

      {centre.services.length > 0 ? (
        <ul aria-label={`${centre.name} services`} className="flex flex-wrap gap-1.5 pt-2.5">
          {centre.services.map((service) => (
            <li
              key={service}
              className="rounded-full bg-app-surface-muted px-2.5 py-0.5 text-xs text-app-secondary"
            >
              {service}
            </li>
          ))}
        </ul>
      ) : null}

      {effectiveStatus === 'verified' ? (
        <div className="mt-3 flex flex-col gap-2">
          {actionableContacts.length > 0 ? (
            actionableContacts.map((contact) => (
              <ContactActionLink
                key={contact.id}
                centreId={centre.id}
                centreName={centre.name}
                contact={contact}
                isPrimaryPhone={contact.id === firstPhoneId}
              />
            ))
          ) : (
            <p
              data-testid={`help-no-contacts-${centre.id}`}
              className="rounded-2xl border border-dashed border-app-border bg-app-surface-muted px-4 py-3 text-xs text-app-secondary"
            >
              No verified phone or SMS contact is currently available for this organisation.
            </p>
          )}

          {centre.physicalAddress === null ? null : (
            <p
              data-testid={`help-address-${centre.id}`}
              className="break-words rounded-2xl bg-app-surface-muted px-3.5 py-2.5 text-xs text-app-secondary"
            >
              <span className="font-semibold text-app-text">Address: </span>
              {centre.physicalAddress}
            </p>
          )}

          {actionableWebsite === null ? null : (
            <a
              href={actionableWebsite}
              target="_blank"
              rel="noopener noreferrer"
              data-testid={`help-website-${centre.id}`}
              className="flex min-h-11 items-center justify-between gap-2 rounded-2xl border border-app-border bg-app-surface px-3.5 py-2 text-xs font-medium text-app-primary transition-colors hover:bg-app-surface-muted"
            >
              <span className="truncate">
                Official website: {actionableWebsite.replace(/^https:\/\//, '')}
              </span>
              <span aria-hidden="true">↗</span>
            </a>
          )}

          <p
            data-testid={`help-verification-meta-${centre.id}`}
            className="pt-1 text-xs text-app-secondary"
          >
            Verified {centre.lastVerifiedAt}
            {centre.sourceReference === null ? '' : ` · ${centre.sourceReference}`}
          </p>
        </div>
      ) : (
        <p
          data-testid={`help-unverified-${centre.id}`}
          className="mt-3 rounded-2xl border border-dashed border-app-border bg-app-surface-muted px-4 py-3 text-xs text-app-secondary"
        >
          {expired
            ? 'Verification has expired and is awaiting re-confirmation. Contact links are hidden until re-verified.'
            : effectiveStatus === 'unverified'
              ? 'This entry is unverified and is not presented as a confirmed emergency service. Contact links are hidden.'
              : 'Contact details are pending official verification. Confirm directly with this organisation before relying on any number.'}
        </p>
      )}
    </Card>
  );
}

/**
 * Separated from `HelpCentresScreen` so empty, unverified, expired, and mixed
 * directory states can be rendered and verified directly in tests.
 */
export function HelpCentreList({
  centres,
  now = new Date(),
}: {
  readonly centres: readonly HelpCentre[];
  readonly now?: Date;
}) {
  if (centres.length === 0) {
    return (
      <Card>
        <p className="text-sm font-medium text-app-text" data-testid="help-empty">
          No help centres are stored on this device yet.
        </p>
        <p className="pt-1 text-sm text-app-secondary">
          The directory is bundled with the app so it stays available offline.
        </p>
      </Card>
    );
  }

  return (
    <ul data-testid="help-list" className="grid list-none grid-cols-1 gap-3 p-0 md:grid-cols-2">
      {centres.map((centre) => (
        <li key={centre.id} data-testid={`help-centre-${centre.id}`}>
          <HelpCentreCard centre={centre} now={now} />
        </li>
      ))}
    </ul>
  );
}

export function HelpCentresScreen({ onBack, onLock }: HelpCentresScreenProps) {
  const [notice, setNotice] = useState<string | null>(null);
  const [filter, setFilter] = useState<DirectoryFilter>('all');
  const [locating, setLocating] = useState(false);
  const [nearbyMap, setNearbyMap] = useState<ReadyNearbyMap | null>(null);
  const [showManualSearch, setShowManualSearch] = useState(false);
  const [manualArea, setManualArea] = useState('');

  const cancelFallback = useRef<(() => void) | null>(null);
  const mountedRef = useRef(true);
  const locationRunRef = useRef(0);

  const now = useMemo(() => new Date(), []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      locationRunRef.current += 1;
      cancelFallback.current?.();
      cancelFallback.current = null;
    };
  }, []);

  const handleLock = useCallback(() => {
    locationRunRef.current += 1;
    cancelFallback.current?.();
    cancelFallback.current = null;
    setNearbyMap(null);
    setManualArea('');
    setNotice(null);
    onLock();
  }, [onLock]);

  const verifiedCount = useMemo(
    () =>
      HELP_CENTRES.filter((centre) => getEffectiveVerificationStatus(centre, now) === 'verified')
        .length,
    [now],
  );
  const pendingCount = HELP_CENTRES.length - verifiedCount;

  const visibleCentres = useMemo(
    () =>
      filter === 'verified'
        ? HELP_CENTRES.filter((centre) => getEffectiveVerificationStatus(centre, now) === 'verified')
        : HELP_CENTRES,
    [filter, now],
  );

  /**
   * Requests real browser geolocation ONLY after explicit user tap.
   * Never invents coordinates, never stores coordinates, and falls back
   * honestly to manual area search if permission is denied or unavailable.
   */
  const findNearbyWithLocation = useCallback(async (): Promise<void> => {
    cancelFallback.current?.();
    cancelFallback.current = null;

    if (isOffline()) {
      setNotice(OFFLINE_MAPS_NOTICE);
      setNearbyMap(null);
      return;
    }

    const run = (locationRunRef.current += 1);
    setLocating(true);
    setNotice(null);
    setNearbyMap(null);

    const outcome = await requestLocation(NEARBY_LOCATION_TIMEOUT_MS);
    if (!mountedRef.current || locationRunRef.current !== run) {
      return;
    }
    setLocating(false);

    if (outcome.status !== 'shared') {
      setShowManualSearch(true);
      setNotice(
        outcome.status === 'denied'
          ? 'Location permission was refused. Use the manual map search below instead.'
          : outcome.status === 'timeout'
            ? 'Could not get your location in time. Use the manual map search below instead.'
            : 'Location is unavailable on this browser right now. Use the manual map search below instead.',
      );
      return;
    }

    const geoHref = buildNearbyGeoLink(outcome.latitude, outcome.longitude, NEARBY_MAPS_QUERY);
    const mapsHref = buildNearbyMapsLink(outcome.latitude, outcome.longitude, NEARBY_MAPS_QUERY);
    if (geoHref === null || mapsHref === null) {
      setShowManualSearch(true);
      setNotice('Valid coordinates were not returned. Use the manual map search below instead.');
      return;
    }

    setNearbyMap({
      geoHref,
      mapsHref,
      coordsLabel: outcome.text,
    });
  }, []);

  const handleOpenNearbyGeo = (event: MouseEvent<HTMLAnchorElement>): void => {
    cancelFallback.current?.();
    cancelFallback.current = null;
    if (nearbyMap === null) {
      event.preventDefault();
      return;
    }
    if (isOffline()) {
      event.preventDefault();
      setNotice(OFFLINE_MAPS_NOTICE);
      return;
    }
    setNotice(null);
    cancelFallback.current = scheduleMapsFallback(nearbyMap.mapsHref);
  };

  const handleManualMapClick = (event: MouseEvent<HTMLAnchorElement>): void => {
    if (isOffline()) {
      event.preventDefault();
      setNotice(OFFLINE_MAPS_NOTICE);
      return;
    }
    setNotice(null);
  };

  const manualSearchHref = buildManualMapsSearchLink(manualArea, NEARBY_MAPS_QUERY);

  return (
    <VaultPanel wide>
      <header className="pt-safe sticky top-0 z-20 flex items-center justify-between gap-2 rounded-3xl bg-app-primary px-4 pb-3 text-app-primary-on shadow-app-header">
        <h2 className="text-lg font-semibold">Help Centres</h2>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onBack}
            data-testid="help-back"
            className="min-h-11 rounded-2xl px-3 text-sm font-medium hover:bg-white/10"
          >
            Back
          </button>
          <button
            type="button"
            onClick={handleLock}
            aria-label="Lock vault and return to calculator"
            data-testid="private-area-lock"
            className="min-h-11 rounded-2xl px-3 text-sm font-medium hover:bg-white/10"
          >
            Lock now
          </button>
        </div>
      </header>

      <Card>
        <div data-testid="help-nearby-card" className="flex flex-col gap-3">
          <CardHeading>Search for a Police Station</CardHeading>
          <p className="text-xs text-app-secondary">
            To open a map near you, your browser will ask for your location only after you press the
            button below. Your coordinates are not saved, not shared with contacts, and never sent
            to CAIMEx.
          </p>

          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              disabled={locating}
              aria-busy={locating}
              onClick={() => void findNearbyWithLocation()}
              data-testid="help-find-nearby"
              className="flex min-h-14 flex-1 items-center justify-center gap-2 rounded-2xl bg-app-primary px-4 text-sm font-semibold text-app-primary-on shadow-app-card transition hover:bg-app-primary-strong active:scale-95 disabled:cursor-wait disabled:opacity-70"
            >
              <LocationIcon className="h-5 w-5 shrink-0" />
              {locating ? 'Getting your location…' : 'Use my location to search nearby'}
            </button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setShowManualSearch((open) => !open)}
              data-testid="help-toggle-manual-search"
            >
              {showManualSearch ? 'Hide manual search' : 'Search manually instead'}
            </Button>
          </div>

          {nearbyMap === null ? null : (
            <div
              role="status"
              data-testid="help-nearby-ready"
              className="flex flex-col gap-2 rounded-2xl border border-app-primary bg-app-primary-soft p-3"
            >
              <p className="text-xs font-medium text-app-text">
                Location ready ({nearbyMap.coordsLabel}). Open your map app to search nearby police
                stations:
              </p>
              <div className="flex flex-wrap gap-2">
                <a
                  href={nearbyMap.geoHref}
                  onClick={handleOpenNearbyGeo}
                  data-testid="help-open-nearby-map"
                  className="flex min-h-11 items-center justify-center rounded-2xl bg-app-primary px-4 text-xs font-semibold text-app-primary-on transition hover:bg-app-primary-strong"
                >
                  Open Map App
                </a>
                <a
                  href={nearbyMap.mapsHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={handleManualMapClick}
                  data-testid="help-open-nearby-web"
                  className="flex min-h-11 items-center justify-center rounded-2xl border border-app-border bg-app-surface px-4 text-xs font-medium text-app-text hover:bg-app-surface-muted"
                >
                  Open in Maps Website ↗
                </a>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setNearbyMap(null)}
                  data-testid="help-clear-location"
                >
                  Clear
                </Button>
              </div>
            </div>
          )}

          {showManualSearch ? (
            <div
              data-testid="help-manual-search-section"
              className="flex flex-col gap-2 rounded-2xl border border-app-border bg-app-surface-muted p-3"
            >
              <label htmlFor="help-manual-area" className="flex flex-col gap-1">
                <span className="text-xs font-medium text-app-secondary">
                  Manual search without GPS — enter an optional town or suburb
                </span>
                <input
                  id="help-manual-area"
                  data-testid="help-manual-area"
                  type="text"
                  autoComplete="off"
                  maxLength={80}
                  value={manualArea}
                  onChange={(event) => setManualArea(event.target.value.slice(0, 80))}
                  placeholder="e.g., Harare, Bulawayo, Mutare"
                  className="min-h-11 rounded-2xl border border-app-border bg-app-surface px-3 text-sm text-app-text"
                />
              </label>
              <a
                href={manualSearchHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={handleManualMapClick}
                data-testid="help-manual-search-link"
                className="flex min-h-11 w-full items-center justify-center rounded-2xl bg-app-primary px-4 text-xs font-semibold text-app-primary-on transition hover:bg-app-primary-strong"
              >
                Search for a Police Station in Maps ↗
              </a>
            </div>
          ) : null}

          {notice === null ? null : (
            <p
              role="alert"
              data-testid="help-notice"
              className="rounded-2xl bg-app-danger-soft px-4 py-2 text-xs text-app-text"
            >
              {notice}
            </p>
          )}
        </div>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <p className="text-xs text-app-secondary" data-testid="help-summary">
          {SUPPORT_DIRECTORY_METADATA.country} directory · {verifiedCount} verified
          {pendingCount > 0 ? ` · ${pendingCount} awaiting verification` : ''}
        </p>
        <div role="group" aria-label="Filter support directory" className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setFilter('all')}
            aria-pressed={filter === 'all'}
            data-testid="help-filter-all"
            className={
              filter === 'all'
                ? 'min-h-11 rounded-2xl bg-app-primary px-3 text-xs font-semibold text-app-primary-on'
                : 'min-h-11 rounded-2xl border border-app-border bg-app-surface px-3 text-xs font-medium text-app-secondary hover:bg-app-surface-muted'
            }
          >
            All ({HELP_CENTRES.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('verified')}
            aria-pressed={filter === 'verified'}
            data-testid="help-filter-verified"
            className={
              filter === 'verified'
                ? 'min-h-11 rounded-2xl bg-app-primary px-3 text-xs font-semibold text-app-primary-on'
                : 'min-h-11 rounded-2xl border border-app-border bg-app-surface px-3 text-xs font-medium text-app-secondary hover:bg-app-surface-muted'
            }
          >
            Verified only ({verifiedCount})
          </button>
        </div>
      </div>

      <HelpCentreList centres={visibleCentres} now={now} />

      <footer className="mt-auto flex flex-col items-center gap-1 pt-4 text-center">
        <p className="text-xs text-app-secondary">
          Kept on this device, so this list opens without a connection.
          {SUPPORT_DIRECTORY_METADATA.updatedAt === null
            ? ''
            : ` Directory reviewed ${SUPPORT_DIRECTORY_METADATA.updatedAt}.`}
        </p>
        <p className="text-xs text-app-secondary" data-testid="help-placeholder-note">
          Unverified or expired contact links are withheld until directly confirmed with each
          service. Verified entries show their source and verification date.
        </p>
      </footer>
    </VaultPanel>
  );
}
