'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card, CardHeading } from '@/components/ui/Card';
import { ShieldAlertIcon } from '@/components/ui/icons';
import {
  createAlert,
  createAlertLog,
  createContactBook,
  transition,
  DELIVERY_METHOD,
  describeAlertStatus,
  requestLocation,
  buildAlertMessage,
  buildSmsComposerLink,
  buildSmsLink,
  type LocationOutcome,
  type TrustedContactInput,
} from '@/features/emergency';
import type { VaultStore } from '@/features/privateArea';
import type { EmergencyAlert, EncryptedPayload, TrustedContact } from '@/types';
import { TrustedContactsCard } from './TrustedContactsCard';
import { VaultPanel } from './VaultPanel';

/**
 * Emergency SOS — prepare, review, and hand off an emergency message.
 *
 * It prepares; it does not transmit. The application has no server, no SMS
 * account and no way to prove delivery, so the prepared message is handed to
 * the phone's messaging app through a real `sms:` link and only when the user
 * taps that link after reviewing the text.
 *
 * Location is strictly opt-in: geolocation is never requested unless the user
 * explicitly enables location sharing before preparing the message.
 */

type Step = 'idle' | 'preparing' | 'ready';

/** How long an opted-in position request may wait before preparing without one. */
const POSITION_WAIT_MS = 2_500;

/**
 * Builds the editable SOS draft: the lead message, the opted-in position when
 * available, and any additional saved trusted contacts beyond the primary
 * recipient. Unverified or placeholder numbers are never injected.
 */
function buildSosPayload(
  position: string | null,
  otherContacts: readonly TrustedContact[],
): string {
  const lead = buildAlertMessage(position);
  if (otherContacts.length === 0) {
    return lead;
  }
  const reachable = otherContacts.map(
    (contact) => `${contact.displayName} ${contact.phoneNumber}`,
  );
  return `${lead}\nAlso reach: ${reachable.join(', ')}`;
}

export interface SOSDashboardScreenProps {
  readonly vault: VaultStore | null;
  readonly onBack: () => void;
  readonly onLock: () => void;
}

export function SOSDashboardScreen({ vault, onBack, onLock }: SOSDashboardScreenProps) {
  const [contacts, setContacts] = useState<readonly TrustedContact[]>([]);
  const [contactsLoading, setContactsLoading] = useState<boolean>(vault !== null);
  const [selectedContactId, setSelectedContactId] = useState<string | null>(null);
  const [manualRecipient, setManualRecipient] = useState(false);
  const [includeLocation, setIncludeLocation] = useState(false);

  const [alert, setAlert] = useState<EmergencyAlert | null>(null);
  const [step, setStep] = useState<Step>('idle');
  const [payload, setPayload] = useState<string | null>(null);
  const [lastLocation, setLastLocation] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);

  // A press claims a run number. Reset, a new press and an unmount each move it
  // on, so a slow position fix or a pending timer can never write its result
  // into a screen that has already moved on.
  const runRef = useRef(0);
  const timerRef = useRef<number | null>(null);

  const book = useMemo(() => (vault === null ? null : createContactBook(vault)), [vault]);
  const log = useMemo(() => (vault === null ? null : createAlertLog(vault)), [vault]);

  const reloadContacts = useCallback(async () => {
    if (book === null) {
      setContacts([]);
      setContactsLoading(false);
      return;
    }
    setContactsLoading(true);
    try {
      const next = await book.list();
      setContacts(next);
    } finally {
      setContactsLoading(false);
    }
  }, [book]);

  // Clear decrypted contact, draft, and location state immediately if the vault
  // locks while this component is still mounted.
  useEffect(() => {
    if (vault === null) {
      setContacts([]);
      setContactsLoading(false);
      setSelectedContactId(null);
      setManualRecipient(false);
      setIncludeLocation(false);
      setAlert(null);
      setStep('idle');
      setPayload(null);
      setLastLocation(null);
      setNotice(null);
      setCopyStatus(null);
      return;
    }
    void reloadContacts();
  }, [vault, reloadContacts]);

  // Keep the active recipient selection valid when contacts are added, edited,
  // or deleted. Defaults to the primary contact (or first saved contact) unless
  // the user explicitly chose manual recipient selection.
  useEffect(() => {
    if (contacts.length === 0) {
      setSelectedContactId(null);
      return;
    }
    if (manualRecipient) {
      return;
    }
    const stillExists =
      selectedContactId !== null && contacts.some((contact) => contact.id === selectedContactId);
    if (!stillExists) {
      const preferred = contacts.find((contact) => contact.isPrimary) ?? contacts[0] ?? null;
      setSelectedContactId(preferred?.id ?? null);
    }
  }, [contacts, manualRecipient, selectedContactId]);

  const selectedContact = useMemo(
    () => contacts.find((contact) => contact.id === selectedContactId) ?? null,
    [contacts, selectedContactId],
  );

  // What happened last time, read back from the vault so the screen cannot
  // quietly forget an alert that was prepared on an earlier day.
  useEffect(() => {
    if (log === null) {
      return;
    }
    let cancelled = false;
    void log.latest().then(async (latest) => {
      if (cancelled || latest === null) {
        return;
      }
      setAlert((current) => current ?? latest);
      if (latest.locationPayload !== null && vault !== null) {
        const text = await vault.openText(latest.locationPayload);
        if (!cancelled) {
          setLastLocation(text);
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [log, vault]);

  // Nothing may outlive the screen: a hand-off that completes after the area
  // has locked would write an alert nobody is looking at.
  useEffect(() => {
    return () => {
      runRef.current += 1;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  /** Writes the alert and reports whether the honest record was kept. */
  const record = useCallback(
    async (next: EmergencyAlert, message: string): Promise<void> => {
      setAlert(next);
      if (log === null) {
        setNotice(`${message} This device refused to keep a record of it.`);
        return;
      }
      try {
        const saved = await log.save(next);
        setNotice(saved ? message : `${message} This device refused to keep a record of it.`);
      } catch {
        setNotice(`${message} This device refused to keep a record of it.`);
      }
    },
    [log],
  );

  const handleSaveContact = useCallback(
    async (input: TrustedContactInput, id?: string): Promise<boolean> => {
      if (book === null) {
        return false;
      }
      const saved = await book.save(input, id);
      if (saved === null) {
        return false;
      }
      await reloadContacts();
      if (id === undefined && (saved.isPrimary || selectedContactId === null)) {
        setManualRecipient(false);
        setSelectedContactId(saved.id);
      }
      return true;
    },
    [book, reloadContacts, selectedContactId],
  );

  const handleRemoveContact = useCallback(
    async (id: string): Promise<boolean> => {
      if (book === null) {
        return false;
      }
      const removed = await book.remove(id);
      if (!removed) {
        return false;
      }
      if (selectedContactId === id) {
        setSelectedContactId(null);
      }
      await reloadContacts();
      return true;
    },
    [book, reloadContacts, selectedContactId],
  );

  const handleSelectContact = useCallback((contact: TrustedContact) => {
    setManualRecipient(false);
    setSelectedContactId(contact.id);
  }, []);

  const handleSelectManualRecipient = useCallback(() => {
    setManualRecipient(true);
    setSelectedContactId(null);
  }, []);

  /**
   * Prepares the SOS message for review.
   *
   * Geolocation is requested ONLY when `includeLocation` has been explicitly
   * enabled by the user. When enabled, a deadline ensures a stalled permission
   * prompt cannot block the screen. Nothing is sent automatically.
   */
  const startSos = useCallback(() => {
    if (step !== 'idle') {
      return;
    }
    const run = (runRef.current += 1);
    const next = createAlert(DELIVERY_METHOD);
    const wantsLocation = includeLocation;
    const otherContacts =
      selectedContact === null
        ? contacts
        : contacts.filter((contact) => contact.id !== selectedContact.id);

    setStep('preparing');
    setNotice(null);
    setCopyStatus(null);
    setPayload(null);
    setAlert(next);

    void (async () => {
      try {
        let positionText: string | null = null;
        let positionNote = 'Location not included.';

        if (wantsLocation) {
          const position = requestLocation(POSITION_WAIT_MS);
          const deadline = new Promise<null>((resolve) => {
            timerRef.current = window.setTimeout(() => {
              timerRef.current = null;
              resolve(null);
            }, POSITION_WAIT_MS);
          });
          const outcome: LocationOutcome | null = await Promise.race([position, deadline]);
          if (timerRef.current !== null) {
            window.clearTimeout(timerRef.current);
            timerRef.current = null;
          }
          if (runRef.current !== run) {
            return;
          }

          if (outcome === null) {
            positionNote = 'No position was ready in time. You can still share the message without it.';
          } else if (outcome.status === 'shared') {
            positionText = outcome.text;
            positionNote = 'Your position was added.';
          } else {
            positionNote = outcome.detail;
          }
        }

        let locationPayload: EncryptedPayload | null = null;
        if (positionText !== null && vault !== null) {
          try {
            locationPayload = await vault.sealText(`emergency-location:${next.id}`, positionText);
            setLastLocation(positionText);
          } catch {
            positionNote = 'Your position was added, but it could not be stored on this device.';
          }
        }
        if (runRef.current !== run) {
          return;
        }

        const body = buildSosPayload(positionText, otherContacts);

        const prepared = transition(next, 'CONFIRMING', 'The alert was prepared for review.', {
          locationConsentGranted: wantsLocation && positionText !== null,
          locationPayload,
        });
        const queued = transition(
          prepared,
          'QUEUED',
          positionText === null
            ? 'Message prepared without a position. Nothing has been sent.'
            : 'Message prepared with a position. Nothing has been sent.',
        );

        setPayload(body);
        setStep('ready');
        await record(
          queued,
          `${positionNote} Review the message below, then open your messaging app and press send there.`,
        );
      } catch {
        if (runRef.current !== run) {
          return;
        }
        const failed = transition(next, 'FAILED', 'The message could not be prepared.', {
          failureReason: 'The message could not be prepared on this device.',
        });
        setStep('idle');
        setPayload(null);
        await record(failed, 'Nothing was sent.');
      }
    })();
  }, [contacts, includeLocation, record, selectedContact, step, vault]);

  /**
   * Records the hand-off at the moment the user opens their messaging app.
   *
   * The app still cannot know whether the message was sent, so the record stops
   * at `SENDING` and says so. `SENT` remains reserved for a provider that
   * actually confirms submission.
   */
  const openMessages = useCallback(() => {
    if (alert === null || alert.status === 'SENDING' || alert.status === 'SENT') {
      return;
    }
    void record(
      transition(alert, 'SENDING', 'The messaging app was opened with the prepared message.'),
      'Your messaging app was opened. Press send there. This app cannot confirm whether the message was sent.',
    );
  }, [alert, record]);

  const copyMessage = useCallback(async () => {
    if (payload === null) {
      return;
    }
    try {
      if (typeof navigator === 'undefined' || navigator.clipboard === undefined) {
        throw new Error('clipboard unavailable');
      }
      await navigator.clipboard.writeText(payload);
      setCopyStatus('Message copied.');
    } catch {
      setCopyStatus('Could not copy automatically. Select the message above and copy it yourself.');
    }
  }, [payload]);

  const reset = useCallback(() => {
    const cancelledBeforeHandOff =
      step !== 'idle' &&
      alert !== null &&
      alert.status !== 'SENDING' &&
      alert.status !== 'SENT';

    runRef.current += 1;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setStep('idle');
    setPayload(null);
    setCopyStatus(null);

    if (cancelledBeforeHandOff && alert !== null) {
      void record(
        transition(
          alert,
          'CANCELLED',
          step === 'preparing'
            ? 'Cancelled before the message was prepared.'
            : 'The prepared message was discarded before the messaging app was opened.',
        ),
        'Nothing was sent.',
      );
      return;
    }

    if (alert?.status === 'SENDING') {
      setNotice(
        'Your messaging app was opened. This app cannot confirm whether the message was sent.',
      );
      return;
    }

    setNotice(null);
  }, [alert, record, step]);

  // Uses the explicitly chosen saved trusted contact, or the recipient-free
  // composer so the user picks the recipient in their messaging app. Never
  // addresses an unverified or hardcoded number.
  const smsHref =
    payload === null
      ? null
      : selectedContact !== null
        ? buildSmsLink(selectedContact.phoneNumber, payload)
        : buildSmsComposerLink(payload);

  return (
    <VaultPanel>
      <header className="pt-safe sticky top-0 z-20 flex items-center justify-between gap-2 rounded-3xl bg-app-primary px-4 pb-3 text-app-primary-on shadow-app-header">
        <Button variant="onPrimary" onClick={onBack} data-testid="emergency-back">
          Back
        </Button>
        <div className="flex items-center gap-2">
          <ShieldAlertIcon className="h-5 w-5" />
          <h2 className="text-lg font-semibold text-app-primary-on">Emergency SOS</h2>
        </div>
        <Button
          variant="onPrimary"
          onClick={onLock}
          aria-label="Lock vault and return to calculator"
          data-testid="private-area-lock"
        >
          Lock now
        </Button>
      </header>

      <Card>
        <CardHeading>1. Choose recipient &amp; options</CardHeading>
        <div className="flex flex-col gap-3 pt-3">
          {contacts.length > 0 ? (
            <fieldset className="flex flex-col gap-2" data-testid="sos-recipient-picker">
              <legend className="text-xs font-medium text-app-secondary">Send message to</legend>
              {contacts.map((contact) => {
                const checked = !manualRecipient && selectedContactId === contact.id;
                return (
                  <label
                    key={contact.id}
                    className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-2xl border border-app-border bg-app-surface-muted px-3 py-2 has-checked:border-app-primary has-checked:bg-app-primary-soft"
                  >
                    <span className="flex items-center gap-3">
                      <input
                        type="radio"
                        name="sos-recipient"
                        checked={checked}
                        onChange={() => handleSelectContact(contact)}
                        data-testid={`sos-recipient-${contact.id}`}
                        className="h-4 w-4 accent-app-primary"
                      />
                      <span className="flex flex-col">
                        <span className="text-sm font-semibold text-app-text">
                          {contact.displayName}
                          {contact.isPrimary ? ' · Primary' : ''}
                        </span>
                        <span className="text-xs tabular-nums text-app-secondary">
                          {contact.phoneNumber}
                          {contact.relationship.length > 0 ? ` · ${contact.relationship}` : ''}
                        </span>
                      </span>
                    </span>
                  </label>
                );
              })}
              <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-2xl border border-app-border bg-app-surface-muted px-3 py-2 has-checked:border-app-primary has-checked:bg-app-primary-soft">
                <input
                  type="radio"
                  name="sos-recipient"
                  checked={manualRecipient}
                  onChange={handleSelectManualRecipient}
                  data-testid="sos-recipient-manual"
                  className="h-4 w-4 accent-app-primary"
                />
                <span className="text-sm text-app-text">Choose recipient in my messaging app</span>
              </label>
            </fieldset>
          ) : (
            <p className="text-xs text-app-secondary" data-testid="sos-no-contacts">
              No trusted contacts saved yet. Add one below to pre-fill their number, or prepare a
              message now and pick the recipient in your messaging app.
            </p>
          )}

          <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-2xl border border-app-border bg-app-surface-muted px-3 py-2.5">
            <input
              type="checkbox"
              checked={includeLocation}
              disabled={step === 'preparing'}
              onChange={(event) => setIncludeLocation(event.target.checked)}
              data-testid="sos-include-location"
              className="mt-0.5 h-4 w-4 shrink-0 accent-app-primary"
            />
            <span className="flex flex-col gap-0.5">
              <span className="text-sm font-medium text-app-text">
                Include my current location (optional)
              </span>
              <span className="text-xs text-app-secondary">
                Off by default. Your browser only requests GPS coordinates if you turn this on and
                prepare the message.
              </span>
            </span>
          </label>
        </div>
      </Card>

      {step === 'ready' && payload !== null && smsHref !== null ? (
        <Card>
          <div
            role="status"
            data-testid="emergency-ready"
            className="flex flex-col gap-3"
          >
            <div className="flex flex-col gap-1">
              <p className="text-xl font-extrabold tracking-wide text-app-text">
                2. Review &amp; share SOS message
              </p>
              <p className="text-sm font-semibold text-app-danger">
                Not sent yet — confirm sending inside your messaging app.
              </p>
              <p className="text-xs text-app-secondary" data-testid="emergency-recipient-summary">
                {selectedContact !== null
                  ? `Recipient: ${selectedContact.displayName} (${selectedContact.phoneNumber})`
                  : 'Recipient: You will pick the recipient in your messaging app.'}
              </p>
            </div>

            <label htmlFor="emergency-message-input" className="flex flex-col gap-1">
              <span className="text-xs font-medium text-app-secondary">
                Message text (you can edit before sharing)
              </span>
              <textarea
                id="emergency-message-input"
                data-testid="emergency-message-input"
                rows={4}
                value={payload}
                onChange={(event) => setPayload(event.target.value)}
                className="w-full rounded-2xl border border-app-border bg-app-surface-muted p-3 text-sm text-app-text"
              />
            </label>

            <div className="flex flex-col gap-2">
              <a
                href={smsHref}
                onClick={openMessages}
                data-testid="emergency-open-messages"
                className="flex min-h-14 w-full items-center justify-center rounded-2xl bg-app-primary px-5 text-base font-semibold text-app-primary-on shadow-app-card transition hover:bg-app-primary-strong active:scale-95"
              >
                {selectedContact !== null
                  ? `Open Messages for ${selectedContact.displayName}`
                  : 'Open Messages'}
              </a>
              <button
                type="button"
                onClick={() => void copyMessage()}
                data-testid="emergency-copy"
                className="flex min-h-11 w-full items-center justify-center rounded-2xl border border-app-accent bg-app-surface px-3 text-sm font-medium text-app-text transition-colors hover:bg-app-accent-soft"
              >
                Copy message
              </button>
              <p
                role="status"
                className="min-h-5 text-center text-xs text-app-secondary"
                data-testid="emergency-copy-status"
              >
                {copyStatus ?? ''}
              </p>
            </div>

            <div className="flex justify-center">
              <button
                type="button"
                onClick={reset}
                data-testid="emergency-reset"
                className="min-h-11 rounded-xl px-3 text-sm font-medium text-app-secondary underline underline-offset-4 hover:text-app-text"
              >
                Discard &amp; start over
              </button>
            </div>
          </div>
        </Card>
      ) : (
        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={startSos}
            disabled={step === 'preparing'}
            aria-busy={step === 'preparing'}
            data-testid="emergency-help"
            className={
              step === 'preparing'
                ? 'flex min-h-[132px] w-full items-center justify-center gap-3 rounded-2xl bg-app-danger px-5 py-6 text-2xl font-extrabold tracking-wide text-app-danger-on shadow-app-raised disabled:cursor-wait sm:text-3xl'
                : 'flex min-h-[132px] w-full flex-col items-center justify-center gap-1 rounded-2xl bg-app-danger px-5 py-6 text-2xl font-extrabold tracking-wide text-app-danger-on shadow-app-raised transition hover:opacity-90 active:scale-95 sm:text-3xl'
            }
          >
            {step === 'preparing' ? (
              <>
                <span
                  className="h-7 w-7 animate-spin rounded-full border-[3px] border-current border-t-transparent"
                  aria-hidden="true"
                />
                Preparing message…
              </>
            ) : (
              <>
                <span>PREPARE SOS MESSAGE</span>
                <span className="text-xs font-medium tracking-normal opacity-90">
                  {selectedContact !== null
                    ? `For ${selectedContact.displayName} · Review before sending`
                    : 'Choose recipient in your messaging app · Review before sending'}
                </span>
              </>
            )}
          </button>

          {step === 'preparing' ? (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={reset}
                data-testid="emergency-reset"
                className="min-h-11 rounded-xl px-3 text-sm font-medium text-app-secondary underline underline-offset-4 hover:text-app-text"
              >
                Cancel
              </button>
            </div>
          ) : null}
        </div>
      )}

      <TrustedContactsCard
        contacts={contacts}
        loading={contactsLoading}
        persistent={vault?.isPersistent() ?? false}
        selectedContactId={manualRecipient ? null : selectedContactId}
        onSelect={handleSelectContact}
        onSave={handleSaveContact}
        onRemove={handleRemoveContact}
      />

      <footer className="mt-auto flex flex-col items-center gap-1 pt-2 text-center">
        <p role="status" className="text-xs text-app-secondary" data-testid="emergency-notice">
          {notice ?? ''}
        </p>
        <p className="text-xs text-app-secondary" data-testid="emergency-last-alert">
          {describeAlertStatus(alert)}
        </p>
        {payload === null ? null : (
          <p
            className="whitespace-pre-line text-xs text-app-secondary"
            data-testid="emergency-message"
          >
            {payload}
          </p>
        )}
        {lastLocation === null ? null : (
          <p className="text-xs text-app-secondary">Last recorded position: {lastLocation}</p>
        )}
        <p className="text-xs text-app-secondary">
          Nothing is sent automatically. You review the text and press send in your messaging app.
          Verify every number before you rely on it.
        </p>
      </footer>
    </VaultPanel>
  );
}
