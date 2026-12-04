'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { ShieldAlertIcon } from '@/components/ui/icons';
import {
  buildAlertMessage,
  buildSmsComposerLink,
  buildSmsLink,
  createAlert,
  createAlertLog,
  createContactBook,
  DELIVERY_METHOD,
  describeAlertStatus,
  isDialableNumber,
  requestLocation,
  transition,
  type LocationOutcome,
  type TrustedContactInput,
} from '@/features/emergency';
import type { VaultStore } from '@/features/privateArea';
import type { EmergencyAlert, EncryptedPayload, TrustedContact } from '@/types';
import { TrustedContactsCard } from './TrustedContactsCard';
import { VaultPanel } from './VaultPanel';

/**
 * Emergency SOS — calm 3-step flow:
 *  1. Prepare SOS (auto-selected valid primary contact + one dominant action)
 *  2. Review message (editable text, recipient confirmation, optional location)
 *  3. Send using messaging application (real `sms:` hand-off + copy fallback)
 *
 * It prepares; it does not silently transmit. Location is strictly opt-in from
 * the review screen and is off by default.
 */

type Step = 'prepare' | 'review';

const POSITION_WAIT_MS = 4_000;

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
  const [contactsSheetOpen, setContactsSheetOpen] = useState(false);

  const [step, setStep] = useState<Step>('prepare');
  const [includeLocation, setIncludeLocation] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationNote, setLocationNote] = useState<string | null>(null);

  const [alert, setAlert] = useState<EmergencyAlert | null>(null);
  const [payload, setPayload] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);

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

  useEffect(() => {
    if (vault === null) {
      setContacts([]);
      setContactsLoading(false);
      setSelectedContactId(null);
      setManualRecipient(false);
      setContactsSheetOpen(false);
      setStep('prepare');
      setIncludeLocation(false);
      setLocating(false);
      setLocationNote(null);
      setAlert(null);
      setPayload(null);
      setNotice(null);
      setCopyStatus(null);
      return;
    }
    void reloadContacts();
  }, [vault, reloadContacts]);

  const primaryContact = useMemo(
    () => contacts.find((contact) => contact.isPrimary) ?? null,
    [contacts],
  );
  const primaryContactInvalid =
    primaryContact !== null && !isDialableNumber(primaryContact.phoneNumber);

  // Auto-select valid primary contact; if the primary contact is invalid, do NOT
  // silently fall back to another contact.
  useEffect(() => {
    if (contacts.length === 0) {
      setSelectedContactId(null);
      return;
    }
    if (manualRecipient) {
      return;
    }
    const stillValid =
      selectedContactId !== null &&
      contacts.some(
        (contact) => contact.id === selectedContactId && isDialableNumber(contact.phoneNumber),
      );
    if (stillValid) {
      return;
    }
    if (primaryContact !== null) {
      setSelectedContactId(primaryContactInvalid ? null : primaryContact.id);
      return;
    }
    const firstValid = contacts.find((contact) => isDialableNumber(contact.phoneNumber)) ?? null;
    setSelectedContactId(firstValid?.id ?? null);
  }, [contacts, manualRecipient, primaryContact, primaryContactInvalid, selectedContactId]);

  const selectedContact = useMemo(
    () => contacts.find((contact) => contact.id === selectedContactId) ?? null,
    [contacts, selectedContactId],
  );

  useEffect(() => {
    if (log === null) {
      return;
    }
    let cancelled = false;
    void log.latest().then((latest) => {
      if (cancelled || latest === null) {
        return;
      }
      setAlert((current) => current ?? latest);
    });
    return () => {
      cancelled = true;
    };
  }, [log]);

  useEffect(() => {
    return () => {
      runRef.current += 1;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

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
    if (!isDialableNumber(contact.phoneNumber)) {
      return;
    }
    setManualRecipient(false);
    setSelectedContactId(contact.id);
    setContactsSheetOpen(false);
  }, []);

  const handleSelectManualRecipient = useCallback(() => {
    setManualRecipient(true);
    setSelectedContactId(null);
    setContactsSheetOpen(false);
  }, []);

  /** STEP 1 -> STEP 2: Immediately prepare an editable SOS draft without forcing GPS. */
  const prepareSos = useCallback(() => {
    const otherContacts = contacts.filter(
      (contact) => contact.id !== selectedContact?.id && isDialableNumber(contact.phoneNumber),
    );
    const body = buildSosPayload(null, otherContacts);
    const next = createAlert(DELIVERY_METHOD);
    const prepared = transition(next, 'CONFIRMING', 'The alert was prepared for review.', {
      locationConsentGranted: false,
      locationPayload: null,
    });
    const queued = transition(
      prepared,
      'QUEUED',
      'Message prepared without a position. Nothing has been sent.',
    );

    setIncludeLocation(false);
    setLocating(false);
    setLocationNote(null);
    setCopyStatus(null);
    setPayload(body);
    setStep('review');
    void record(
      queued,
      'Review your message below, then open your messaging app to send it.',
    );
  }, [contacts, record, selectedContact]);

  /** STEP 2 optional location toggle: only requests GPS after explicit user action. */
  const handleToggleLocation = useCallback(
    async (checked: boolean) => {
      setIncludeLocation(checked);
      if (!checked) {
        runRef.current += 1;
        if (timerRef.current !== null) {
          window.clearTimeout(timerRef.current);
          timerRef.current = null;
        }
        setLocating(false);
        setLocationNote('Location removed from draft.');
        setPayload((current) =>
          current === null ? null : current.replace(/\nMy location: [^\n]+/g, ''),
        );
        return;
      }

      const run = (runRef.current += 1);
      setLocating(true);
      setLocationNote('Checking your location…');

      try {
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
        setLocating(false);

        if (outcome === null) {
          setIncludeLocation(false);
          setLocationNote('Location timed out. You can still send your message without it.');
          return;
        }
        if (outcome.status !== 'shared') {
          setIncludeLocation(false);
          setLocationNote(outcome.detail);
          return;
        }

        const coordsText = outcome.text;
        setPayload((current) => {
          const base = (current ?? buildAlertMessage(null)).replace(/\nMy location: [^\n]+/g, '');
          return `${base}\nMy location: ${coordsText}`;
        });

        let locationPayload: EncryptedPayload | null = null;
        if (vault !== null && alert !== null) {
          try {
            locationPayload = await vault.sealText(`emergency-location:${alert.id}`, coordsText);
          } catch {
            // Non-fatal: coordinates are already in the editable draft.
          }
        }
        if (alert !== null) {
          await record(
            transition(alert, 'QUEUED', 'Location coordinates added to the prepared draft.', {
              locationConsentGranted: true,
              locationPayload,
            }),
            'Location coordinates added to your draft. Nothing has been sent yet.',
          );
        }
        setLocationNote('Location coordinates added to your message (not sent yet).');
      } catch {
        if (runRef.current !== run) {
          return;
        }
        setLocating(false);
        setIncludeLocation(false);
        setLocationNote('Could not get your location. You can still send the message without it.');
      }
    },
    [alert, record, vault],
  );

  /** STEP 3: Hand off to the device messaging app without falsely claiming delivery. */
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
      step === 'review' &&
      alert !== null &&
      alert.status !== 'SENDING' &&
      alert.status !== 'SENT';

    runRef.current += 1;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setStep('prepare');
    setIncludeLocation(false);
    setLocating(false);
    setLocationNote(null);
    setPayload(null);
    setCopyStatus(null);

    if (cancelledBeforeHandOff && alert !== null) {
      void record(
        transition(
          alert,
          'CANCELLED',
          'The prepared message was discarded before the messaging app was opened.',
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

      {/* Compact recipient summary — no duplicated contacts list on the main SOS screen */}
      <section
        aria-label="SOS recipient"
        className="flex items-center justify-between gap-3 rounded-2xl border border-app-border bg-app-surface px-4 py-3 shadow-app-card"
        data-testid="sos-selected-recipient"
      >
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-app-secondary">Send to</p>
          {contactsLoading ? (
            <p className="text-sm text-app-secondary">Loading contacts…</p>
          ) : selectedContact !== null ? (
            <div className="flex flex-col">
              <p className="truncate text-base font-semibold text-app-text">
                {selectedContact.displayName}
                {selectedContact.isPrimary ? ' · Primary' : ''}
              </p>
              <p className="text-xs tabular-nums text-app-secondary">
                {selectedContact.phoneNumber}
                {selectedContact.relationship.length > 0
                  ? ` · ${selectedContact.relationship}`
                  : ''}
              </p>
            </div>
          ) : primaryContactInvalid ? (
            <div data-testid="sos-invalid-primary">
              <p className="text-sm font-semibold text-app-danger">
                Primary contact number is invalid
              </p>
              <p className="text-xs text-app-secondary">
                Update the number or choose a recipient in your messaging app.
              </p>
            </div>
          ) : contacts.length === 0 ? (
            <div data-testid="sos-no-contacts">
              <p className="text-sm font-semibold text-app-text">
                Choose recipient in messaging app
              </p>
              <p className="text-xs text-app-secondary">
                No trusted contacts saved yet.
              </p>
            </div>
          ) : (
            <p className="text-sm font-semibold text-app-text">
              Choose recipient in messaging app
            </p>
          )}
        </div>

        <Button
          variant="secondary"
          size="sm"
          onClick={() => setContactsSheetOpen(true)}
          data-testid="sos-change-contact"
        >
          {contacts.length === 0 ? 'Add contact' : 'Change contact'}
        </Button>
      </section>

      {step === 'prepare' ? (
        <div className="flex flex-col gap-3">
          <button
            type="button"
            onClick={prepareSos}
            data-testid="emergency-help"
            className="flex min-h-[124px] w-full flex-col items-center justify-center gap-1 rounded-3xl bg-app-danger px-6 py-6 text-center text-2xl font-extrabold tracking-wide text-app-danger-on shadow-app-raised transition hover:opacity-95 active:scale-[0.99]"
          >
            <span>Prepare SOS Message</span>
            <span className="text-xs font-medium tracking-normal opacity-90">
              {selectedContact !== null
                ? `To ${selectedContact.displayName} · Review before sending`
                : 'Review message & open your messaging app'}
            </span>
          </button>
        </div>
      ) : (
        <section
          aria-label="Review and send SOS"
          role="status"
          data-testid="emergency-ready"
          className="flex flex-col gap-4 rounded-3xl border border-app-border bg-app-surface p-4 shadow-app-card"
        >
          <div className="flex flex-col gap-1">
            <h3 className="text-lg font-bold text-app-text">Review &amp; send SOS</h3>
            <p className="text-xs font-medium text-app-danger">
              Not sent yet — confirm sending in your messaging app.
            </p>
            <p className="text-xs text-app-secondary" data-testid="emergency-recipient-summary">
              {selectedContact !== null
                ? `Recipient: ${selectedContact.displayName} (${selectedContact.phoneNumber})`
                : 'Recipient: Choose in your messaging app'}
            </p>
          </div>

          <label htmlFor="emergency-message-input" className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-app-secondary">
              Message (editable)
            </span>
            <textarea
              id="emergency-message-input"
              data-testid="emergency-message-input"
              rows={4}
              value={payload ?? ''}
              onChange={(event) => setPayload(event.target.value)}
              className="w-full rounded-2xl border border-app-border bg-app-surface-muted p-3 text-sm text-app-text"
            />
          </label>

          {/* Optional location moved to Step 2 Review, strictly OFF by default */}
          <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-2xl border border-app-border bg-app-surface-muted px-3 py-2.5">
            <input
              type="checkbox"
              checked={includeLocation}
              disabled={locating}
              onChange={(event) => void handleToggleLocation(event.target.checked)}
              data-testid="sos-include-location"
              className="mt-0.5 h-4 w-4 shrink-0 accent-app-primary"
            />
            <span className="flex flex-col gap-0.5">
              <span className="text-sm font-medium text-app-text">
                Include my current location (optional)
              </span>
              <span className="text-xs text-app-secondary">
                {locationNote ??
                  'Off by default. GPS is only requested if you turn this on.'}
              </span>
            </span>
          </label>

          {smsHref === null ? null : (
            <div className="flex flex-col gap-2">
              <a
                href={smsHref}
                onClick={openMessages}
                data-testid="emergency-open-messages"
                className="flex min-h-14 w-full items-center justify-center rounded-2xl bg-app-primary px-5 text-base font-semibold text-app-primary-on shadow-app-card transition hover:bg-app-primary-strong active:scale-[0.99]"
              >
                {selectedContact !== null
                  ? `Open Messaging App for ${selectedContact.displayName}`
                  : 'Open Messaging App'}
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
                className="min-h-4 text-center text-xs text-app-secondary"
                data-testid="emergency-copy-status"
              >
                {copyStatus ?? ''}
              </p>
            </div>
          )}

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
        </section>
      )}

      <footer className="mt-auto flex flex-col items-center gap-1 pt-2 text-center">
        {notice === null ? null : (
          <p role="status" className="text-xs text-app-secondary" data-testid="emergency-notice">
            {notice}
          </p>
        )}
        <p className="text-xs text-app-secondary" data-testid="emergency-last-alert">
          {describeAlertStatus(alert)}
        </p>
      </footer>

      <BottomSheet
        open={contactsSheetOpen}
        title="Trusted contacts"
        onClose={() => setContactsSheetOpen(false)}
      >
        <div className="flex flex-col gap-4">
          <button
            type="button"
            onClick={handleSelectManualRecipient}
            data-testid="sos-recipient-manual"
            className="flex min-h-11 w-full items-center justify-between rounded-2xl border border-app-border bg-app-surface-muted px-3 py-2 text-left text-sm font-medium text-app-text hover:bg-app-primary-soft"
          >
            <span>Choose recipient in my messaging app</span>
            {manualRecipient ? (
              <span className="text-xs font-semibold text-app-primary">Selected</span>
            ) : null}
          </button>

          <TrustedContactsCard
            contacts={contacts}
            loading={contactsLoading}
            persistent={vault?.isPersistent() ?? false}
            selectedContactId={manualRecipient ? null : selectedContactId}
            onSelect={handleSelectContact}
            onSave={handleSaveContact}
            onRemove={handleRemoveContact}
          />
        </div>
      </BottomSheet>
    </VaultPanel>
  );
}
