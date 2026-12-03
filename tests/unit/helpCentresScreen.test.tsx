import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { HelpCentreList, HelpCentresScreen } from '@/components/privateArea/HelpCentresScreen';
import {
  HELP_CENTRES,
  OFFLINE_MAPS_NOTICE,
  getActionableContacts,
  getActionableWebsite,
  getEffectiveVerificationStatus,
  scheduleMapsFallback,
  type HelpCentre,
} from '@/features/privateArea';

/**
 * Verified Zimbabwe support directory UI tests.
 */
vi.mock('@/features/privateArea', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/privateArea')>();
  return { ...actual, scheduleMapsFallback: vi.fn() };
});

function renderScreen() {
  const onBack = vi.fn();
  const onLock = vi.fn();
  render(<HelpCentresScreen onBack={onBack} onLock={onLock} />);
  return { onBack, onLock };
}

function blockNavigation(): () => void {
  const stop = (event: Event): void => event.preventDefault();
  document.addEventListener('click', stop, true);
  return () => document.removeEventListener('click', stop, true);
}

describe('help centres - the directory', () => {
  it('renders verified Zimbabwe organisations with source provenance and withholds pending entries', () => {
    renderScreen();

    expect(HELP_CENTRES.length).toBeGreaterThan(0);
    const list = screen.getByTestId('help-list');
    // Mobile-first single column expanding to two columns on larger viewports.
    expect(list).toHaveClass('grid-cols-1');
    expect(list).toHaveClass('md:grid-cols-2');

    for (const centre of HELP_CENTRES) {
      const card = screen.getByTestId(`help-centre-${centre.id}`);
      expect(within(card).getByText(centre.name)).toBeVisible();
      expect(within(card).getByText(centre.description)).toBeVisible();

      if (getEffectiveVerificationStatus(centre) === 'verified') {
        expect(within(card).getByTestId(`help-status-${centre.id}`)).toHaveTextContent('Verified');
        expect(within(card).getByTestId(`help-verification-meta-${centre.id}`)).toHaveTextContent(
          centre.lastVerifiedAt!,
        );
        const actionable = getActionableContacts(centre);
        if (actionable.length > 0 && centre.number !== null) {
          expect(within(card).getByTestId(`help-call-${centre.id}`)).toHaveTextContent(
            centre.number,
          );
        }
        const website = getActionableWebsite(centre);
        if (website !== null) {
          const siteLink = within(card).getByTestId(`help-website-${centre.id}`);
          expect(siteLink).toHaveAttribute('href', website);
          expect(siteLink).toHaveAttribute('rel', 'noopener noreferrer');
        }
      } else {
        expect(within(card).getByTestId(`help-status-${centre.id}`)).toHaveTextContent(
          'Pending verification',
        );
        expect(within(card).getByTestId(`help-unverified-${centre.id}`)).toBeVisible();
        expect(within(card).queryByTestId(`help-call-${centre.id}`)).toBeNull();
        expect(within(card).queryByTestId(`help-website-${centre.id}`)).toBeNull();
      }
    }
  });

  it('filters between all organisations and verified-only organisations', () => {
    renderScreen();

    expect(screen.getByTestId('help-centre-national-gbv-call-centre')).toBeVisible();

    fireEvent.click(screen.getByTestId('help-filter-verified'));
    expect(screen.queryByTestId('help-centre-national-gbv-call-centre')).toBeNull();
    expect(screen.getByTestId('help-centre-musasa')).toBeVisible();
    expect(screen.getByTestId('help-centre-childline')).toBeVisible();

    fireEvent.click(screen.getByTestId('help-filter-all'));
    expect(screen.getByTestId('help-centre-national-gbv-call-centre')).toBeVisible();
  });

  it('renders verified phone, SMS, address, and website links while hiding unverified, pending, missing, and expired links', () => {
    const referenceDate = new Date('2026-12-03T12:00:00.000Z');
    const fixtures: readonly HelpCentre[] = [
      {
        id: 'verified-full',
        name: 'Verified Support Line',
        description: 'Confirmed phone, SMS, address, and website.',
        services: ['Counselling', 'Shelter'],
        contacts: [
          {
            id: 'vf-phone',
            channel: 'phone',
            label: '24/7 Helpline',
            value: '116',
            note: 'Free',
            verified: true,
            withdrawn: false,
            expiresAt: '2027-06-03',
          },
          {
            id: 'vf-sms',
            channel: 'sms',
            label: 'SMS Desk',
            value: '+263 77 123 4567',
            note: null,
            verified: true,
            withdrawn: false,
            expiresAt: '2027-06-03',
          },
          {
            id: 'vf-unverified-extra',
            channel: 'phone',
            label: 'Unverified Alternate',
            value: '+263 77 999 8888',
            note: null,
            verified: false,
            withdrawn: false,
            expiresAt: null,
          },
        ],
        physicalAddress: '10 Samora Machel Ave, Harare',
        websiteUrl: 'https://verified.example.org',
        verificationStatus: 'verified',
        sourceReference: 'Official organisation website',
        lastVerifiedAt: '2026-12-03',
        expiresAt: '2027-06-03',
        withdrawn: false,
        verificationHistory: [],
        number: '116',
        verified: true,
      },
      {
        id: 'verified-no-contacts',
        name: 'Verified Walk-In Centre',
        description: 'Verified physical office with no phone number published.',
        services: ['Walk-in'],
        contacts: [],
        physicalAddress: '20 Main Street, Bulawayo',
        websiteUrl: null,
        verificationStatus: 'verified',
        sourceReference: 'Official directory',
        lastVerifiedAt: '2026-12-03',
        expiresAt: '2027-06-03',
        withdrawn: false,
        verificationHistory: [],
        number: null,
        verified: true,
      },
      {
        id: 'expired-entry',
        name: 'Expired Organisation',
        description: 'Verification date has passed.',
        services: ['Legal aid'],
        contacts: [
          {
            id: 'exp-phone',
            channel: 'phone',
            label: 'Old line',
            value: '08080074',
            note: null,
            verified: true,
            withdrawn: false,
            expiresAt: '2026-06-01',
          },
        ],
        physicalAddress: 'Old Address',
        websiteUrl: 'https://expired.example.org',
        verificationStatus: 'verified',
        sourceReference: 'Old audit',
        lastVerifiedAt: '2025-12-01',
        expiresAt: '2026-06-01',
        withdrawn: false,
        verificationHistory: [],
        number: null,
        verified: false,
      },
      {
        id: 'unverified-entry',
        name: 'Unverified Listing',
        description: 'Not verified with the organisation.',
        services: [],
        contacts: [
          {
            id: 'unv-phone',
            channel: 'phone',
            label: 'Unconfirmed',
            value: '08080131',
            note: null,
            verified: true,
            withdrawn: false,
            expiresAt: null,
          },
        ],
        physicalAddress: null,
        websiteUrl: 'https://unverified.example.org',
        verificationStatus: 'unverified',
        sourceReference: null,
        lastVerifiedAt: null,
        expiresAt: null,
        withdrawn: false,
        verificationHistory: [],
        number: null,
        verified: false,
      },
    ];

    render(<HelpCentreList centres={fixtures} now={referenceDate} />);

    // Verified full entry exposes verified phone, SMS, address, and HTTPS website,
    // while hiding its unverified extra channel.
    expect(screen.getByTestId('help-status-verified-full')).toHaveTextContent('Verified');
    expect(screen.getByTestId('help-call-verified-full')).toHaveAttribute('href', 'tel:116');
    expect(screen.getByTestId('help-contact-vf-sms')).toHaveAttribute('href', 'sms:+263771234567');
    expect(screen.queryByTestId('help-contact-vf-unverified-extra')).toBeNull();
    expect(screen.getByTestId('help-address-verified-full')).toHaveTextContent(
      '10 Samora Machel Ave, Harare',
    );
    expect(screen.getByTestId('help-website-verified-full')).toHaveAttribute(
      'href',
      'https://verified.example.org',
    );

    // Verified entry with missing contacts explains that no phone/SMS is available.
    expect(screen.getByTestId('help-no-contacts-verified-no-contacts')).toHaveTextContent(
      'No verified phone or SMS contact is currently available',
    );
    expect(screen.getByTestId('help-address-verified-no-contacts')).toHaveTextContent(
      '20 Main Street, Bulawayo',
    );

    // Expired entry downgrades to Pending verification and suppresses ALL links.
    expect(screen.getByTestId('help-status-expired-entry')).toHaveTextContent(
      'Pending verification',
    );
    expect(screen.getByTestId('help-unverified-expired-entry')).toHaveTextContent(
      'Verification has expired',
    );
    expect(screen.queryByTestId('help-call-expired-entry')).toBeNull();
    expect(screen.queryByTestId('help-website-expired-entry')).toBeNull();

    // Unverified entry shows Unverified badge and suppresses ALL links.
    expect(screen.getByTestId('help-status-unverified-entry')).toHaveTextContent('Unverified');
    expect(screen.getByTestId('help-unverified-unverified-entry')).toHaveTextContent(
      'not presented as a confirmed emergency service',
    );
    expect(screen.queryByTestId('help-call-unverified-entry')).toBeNull();
    expect(screen.queryByTestId('help-website-unverified-entry')).toBeNull();
  });

  it('keeps both ways out of the area, and hands them over', () => {
    const { onBack, onLock } = renderScreen();

    fireEvent.click(screen.getByTestId('help-back'));
    expect(onBack).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('private-area-lock'));
    expect(onLock).toHaveBeenCalledTimes(1);
  });

  it('explains that unverified or expired contact links are withheld until confirmed', () => {
    renderScreen();
    expect(screen.getByTestId('help-placeholder-note')).toHaveTextContent(
      /withheld until directly confirmed/i,
    );
  });

  it('holds an empty shelf for a device with nothing stored', () => {
    render(<HelpCentreList centres={[]} />);

    expect(screen.getByTestId('help-empty')).toBeVisible();
    expect(screen.queryByTestId('help-list')).toBeNull();
  });
});

describe('help centres - finding help nearby & privacy', () => {
  it('never invokes device geolocation on mount and never emits fake geo:0,0 links', () => {
    const getCurrentPosition = vi.fn();
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: { getCurrentPosition },
    });
    try {
      renderScreen();
      expect(getCurrentPosition).not.toHaveBeenCalled();
      expect(document.body.innerHTML).not.toContain('geo:0,0');
    } finally {
      Reflect.deleteProperty(navigator, 'geolocation');
    }
  });

  it('requests real browser location only on explicit click, uses actual coordinates, and does not persist them', async () => {
    const getCurrentPosition = vi.fn((onSuccess: (pos: GeolocationPosition) => void) =>
      onSuccess({
        coords: { latitude: -17.82922, longitude: 31.05396, accuracy: 15 },
      } as GeolocationPosition),
    );
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: { getCurrentPosition },
    });
    try {
      renderScreen();
      expect(getCurrentPosition).not.toHaveBeenCalled();

      fireEvent.click(screen.getByTestId('help-find-nearby'));
      expect(getCurrentPosition).toHaveBeenCalledTimes(1);

      await waitFor(() => expect(screen.getByTestId('help-nearby-ready')).toBeVisible());
      const openMap = screen.getByTestId('help-open-nearby-map');
      expect(openMap).toHaveAttribute('href', 'geo:-17.82922,31.05396?q=police+station');
      expect(screen.getByTestId('help-open-nearby-web')).toHaveAttribute(
        'href',
        'https://www.google.com/maps/search/police+station/@-17.82922,31.05396,14z',
      );
      expect(window.localStorage.length).toBe(0);

      const unblock = blockNavigation();
      try {
        fireEvent.click(openMap);
      } finally {
        unblock();
      }
      expect(vi.mocked(scheduleMapsFallback)).toHaveBeenCalledWith(
        'https://www.google.com/maps/search/police+station/@-17.82922,31.05396,14z',
      );
    } finally {
      Reflect.deleteProperty(navigator, 'geolocation');
    }
  });

  it('falls back to manual map search when location permission is denied', async () => {
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (
          _onSuccess: unknown,
          onError: (err: GeolocationPositionError) => void,
        ) => onError({ code: 1, PERMISSION_DENIED: 1 } as GeolocationPositionError),
      },
    });
    try {
      renderScreen();
      fireEvent.click(screen.getByTestId('help-find-nearby'));

      await waitFor(() => expect(screen.getByTestId('help-notice')).toBeVisible());
      expect(screen.getByTestId('help-notice')).toHaveTextContent(/permission was refused/i);
      expect(screen.getByTestId('help-manual-search-section')).toBeVisible();

      fireEvent.change(screen.getByTestId('help-manual-area'), { target: { value: 'Bulawayo' } });
      expect(screen.getByTestId('help-manual-search-link')).toHaveAttribute(
        'href',
        'https://www.google.com/maps/search/?api=1&query=police+station+Bulawayo+Zimbabwe',
      );
    } finally {
      Reflect.deleteProperty(navigator, 'geolocation');
    }
  });

  it('says why nothing opened when offline and does not request location or schedule fallback', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const getCurrentPosition = vi.fn();
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: { getCurrentPosition },
    });
    try {
      renderScreen();
      fireEvent.click(screen.getByTestId('help-find-nearby'));

      expect(screen.getByTestId('help-notice')).toHaveTextContent(OFFLINE_MAPS_NOTICE);
      expect(getCurrentPosition).not.toHaveBeenCalled();
      expect(vi.mocked(scheduleMapsFallback)).not.toHaveBeenCalled();
    } finally {
      Reflect.deleteProperty(navigator, 'geolocation');
    }
  });
});
