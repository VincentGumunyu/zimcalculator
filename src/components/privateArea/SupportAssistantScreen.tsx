'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { Card, CardHeading } from '@/components/ui/Card';
import { PhoneIcon } from '@/components/ui/icons';
import { buildTelLink } from '@/features/emergency';
import {
  HELP_CENTRES,
  buildSupportSmsLink,
  getActionableContacts,
  getActionableWebsite,
  getEffectiveVerificationStatus,
  isOffline,
  type HelpCentre,
} from '@/features/privateArea';
import {
  MAX_ASSISTANT_MESSAGE_LENGTH,
  SUPPORT_LANGUAGES,
  type SupportAssistantReadinessResponse,
  type SupportAssistantResponse,
  type SupportAssistantSuccessResponse,
  type SupportLanguage,
} from '@/features/supportAssistant';
import { VaultPanel } from './VaultPanel';

/**
 * Discreet, opt-in AI Support Guide inside the unlocked private area.
 *
 * Privacy & safety guarantees:
 *  - Receives NO vault store, diary, evidence, trusted contacts, or GPS access.
 *  - Checks server readiness (`GET /api/support-assistant`) so missing
 *    credentials or unapproved models are reported upfront without fake replies.
 *  - Requires explicit consent before EVERY independent submission (per-message
 *    checkbox resets to unchecked after each send).
 *  - Sends ONLY the single message the user submits (never conversation history).
 *  - Stores nothing in `localStorage` or `IndexedDB`; locking or leaving clears
 *    all assistant state immediately.
 *  - Grounds every recommended organisation strictly against `HELP_CENTRES` so
 *    only verified active contact links are displayed.
 */

const STARTER_TOPICS: ReadonlyArray<{ readonly label: string; readonly prompt: string }> = [
  {
    label: 'Support options in Zimbabwe',
    prompt: 'What verified support organisations in Zimbabwe can help someone experiencing abuse?',
  },
  {
    label: 'Safety planning basics',
    prompt: 'What are practical general steps to think about in a personal safety plan?',
  },
  {
    label: 'Questions for a counsellor',
    prompt: 'What questions can I prepare before speaking to a counsellor or support organisation?',
  },
  {
    label: 'After an assault (medical care)',
    prompt: 'What should someone know about seeking medical care and support after a sexual assault?',
  },
];

export interface SupportAssistantScreenProps {
  readonly onBack: () => void;
  readonly onLock: () => void;
  readonly onOpenHelpCentres: () => void;
  /** Optional injectable fetch for unit testing. */
  readonly fetchImpl?: typeof fetch;
}

function describeUnavailableReason(readiness: SupportAssistantReadinessResponse): string {
  switch (readiness.reasonCode) {
    case 'model_not_configured':
      return 'The AI Support Guide is unavailable because no pinned AI model has been configured on this server.';
    case 'model_not_approved':
      return 'The AI Support Guide is unavailable because the configured AI model has not been approved for sensitive support conversations.';
    case 'provider_policy_unverified':
      return 'The AI Support Guide is unavailable because provider data-retention requirements have not been verified.';
    default:
      return 'The AI Support Guide is not configured on this server yet.';
  }
}

function GroundedOrganisationCard({
  centre,
  now,
}: {
  readonly centre: HelpCentre;
  readonly now: Date;
}) {
  const status = getEffectiveVerificationStatus(centre, now);
  const contacts = getActionableContacts(centre, now);
  const website = getActionableWebsite(centre, now);

  return (
    <li
      data-testid={`assistant-org-${centre.id}`}
      className="flex flex-col gap-2 rounded-2xl border border-app-border bg-app-surface-muted p-3"
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-sm font-semibold text-app-text">{centre.name}</span>
        <span
          data-testid={`assistant-org-status-${centre.id}`}
          className={
            status === 'verified'
              ? 'shrink-0 rounded-full bg-app-primary-soft px-2 py-0.5 text-xs font-medium text-app-primary'
              : 'shrink-0 rounded-full bg-app-surface px-2 py-0.5 text-xs font-medium text-app-secondary'
          }
        >
          {status === 'verified'
            ? 'Verified'
            : status === 'unverified'
              ? 'Unverified'
              : 'Pending verification'}
        </span>
      </div>
      <p className="text-xs text-app-secondary">{centre.description}</p>
      {status === 'verified' ? (
        <div className="flex flex-col gap-1.5">
          {contacts.slice(0, 2).map((contact) => {
            const href =
              contact.channel === 'sms'
                ? buildSupportSmsLink(contact.value)
                : buildTelLink(contact.value);
            return (
              <a
                key={contact.id}
                href={href}
                data-testid={`assistant-org-contact-${contact.id}`}
                className="flex min-h-11 items-center justify-between gap-2 rounded-xl border border-app-border bg-app-surface px-3 py-2 text-xs font-semibold text-app-text transition-colors hover:bg-app-primary-soft"
              >
                <span className="flex flex-col">
                  <span className="font-normal text-app-secondary">{contact.label}</span>
                  <span className="tabular-nums">{contact.value}</span>
                </span>
                <PhoneIcon className="h-4 w-4 shrink-0 text-app-primary" />
              </a>
            );
          })}
          {centre.physicalAddress === null ? null : (
            <p className="text-xs text-app-secondary">Address: {centre.physicalAddress}</p>
          )}
          {website === null ? null : (
            <a
              href={website}
              target="_blank"
              rel="noopener noreferrer"
              data-testid={`assistant-org-website-${centre.id}`}
              className="text-xs font-medium text-app-primary underline underline-offset-4"
            >
              Official website ({website.replace(/^https:\/\//, '')})
            </a>
          )}
        </div>
      ) : (
        <p
          data-testid={`assistant-org-pending-${centre.id}`}
          className="text-xs text-app-secondary"
        >
          Contact links are withheld while official verification is pending.
        </p>
      )}
    </li>
  );
}

export function SupportAssistantScreen({
  onBack,
  onLock,
  onOpenHelpCentres,
  fetchImpl,
}: SupportAssistantScreenProps) {
  const [disclosureChecked, setDisclosureChecked] = useState(false);
  const [disclosureAccepted, setDisclosureAccepted] = useState(false);
  // Explicit per-submission consent: MUST be checked before each independent send
  // and resets to `false` automatically after every completed submission.
  const [submitConsent, setSubmitConsent] = useState(false);
  const [language, setLanguage] = useState<SupportLanguage>('en');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState<boolean>(() => isOffline());
  const [readiness, setReadiness] = useState<SupportAssistantReadinessResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reply, setReply] = useState<SupportAssistantSuccessResponse | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const now = useMemo(() => new Date(), []);

  // Track live connectivity changes so offline state disables AI submission cleanly.
  useEffect(() => {
    function syncConnectivity(): void {
      setOffline(isOffline());
    }
    syncConnectivity();
    window.addEventListener('online', syncConnectivity);
    window.addEventListener('offline', syncConnectivity);
    return () => {
      window.removeEventListener('online', syncConnectivity);
      window.removeEventListener('offline', syncConnectivity);
    };
  }, []);

  // Check server readiness without sending any user data so unconfigured or
  // unapproved deployments inform the user clearly upfront.
  useEffect(() => {
    if (offline) {
      return;
    }
    const controller = new AbortController();
    const transport = fetchImpl ?? fetch;
    void Promise.resolve()
      .then(() =>
        transport('/api/support-assistant', {
          method: 'GET',
          cache: 'no-store',
          signal: controller.signal,
        }),
      )
      .then(async (res) => {
        if (!res.ok) {
          return;
        }
        const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
        if (
          !controller.signal.aborted &&
          data !== null &&
          typeof data['ready'] === 'boolean' &&
          typeof data['reasonCode'] === 'string'
        ) {
          setReadiness(data as unknown as SupportAssistantReadinessResponse);
        }
      })
      .catch(() => {
        // Silent fallback: submission still checks readiness server-side.
      });
    return () => controller.abort();
  }, [fetchImpl, offline]);

  // Abort any in-flight request when locking or leaving this screen.
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  const handleLock = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setDisclosureChecked(false);
    setDisclosureAccepted(false);
    setSubmitConsent(false);
    setMessage('');
    setReply(null);
    setError(null);
    onLock();
  }, [onLock]);

  const serviceUnavailable = readiness !== null && !readiness.ready;

  const sendQuestion = useCallback(async (): Promise<void> => {
    if (busy || !disclosureAccepted || serviceUnavailable) {
      return;
    }
    if (!submitConsent) {
      setError('Please confirm consent for this message before sending.');
      return;
    }
    if (isOffline()) {
      setOffline(true);
      setError(
        'You are offline. The AI guide needs an internet connection. Your local Help Centres still work offline.',
      );
      return;
    }
    const trimmed = message.trim();
    if (trimmed.length === 0) {
      setError('Write a short question before sending.');
      return;
    }
    if (trimmed.length > MAX_ASSISTANT_MESSAGE_LENGTH) {
      setError(`Keep your question under ${MAX_ASSISTANT_MESSAGE_LENGTH} characters.`);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setBusy(true);
    setError(null);

    try {
      const transport = fetchImpl ?? fetch;
      const res = await transport('/api/support-assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // Single-turn stateless request: ONLY the typed question, language, and
        // explicit per-submission consent flag are ever transmitted.
        body: JSON.stringify({
          message: trimmed,
          language,
          consentConfirmed: true,
        }),
        cache: 'no-store',
        signal: controller.signal,
      });

      const data = (await res.json().catch(() => null)) as SupportAssistantResponse | null;
      if (controller.signal.aborted) {
        return;
      }

      if (!res.ok || data === null || !data.ok) {
        const messageText =
          data !== null && !data.ok
            ? data.error
            : 'The AI support service is unavailable right now. Your message was kept below so you can try again.';
        setError(messageText);
        return;
      }

      setReply(data);
      setMessage('');
      // Reset per-submission consent so every independent question requires fresh consent.
      setSubmitConsent(false);
    } catch (caught) {
      if (caught instanceof Error && caught.name === 'AbortError') {
        return;
      }
      setError(
        'Could not reach the AI support service. Your message was not lost — try again or open the verified Help Centres directory.',
      );
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setBusy(false);
    }
  }, [
    busy,
    disclosureAccepted,
    fetchImpl,
    language,
    message,
    serviceUnavailable,
    submitConsent,
  ]);

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void sendQuestion();
  }

  const groundedOrganisations = useMemo(() => {
    if (reply === null) {
      return [];
    }
    const byId = new Map(HELP_CENTRES.map((centre) => [centre.id, centre]));
    return reply.recommendedOrganisationIds
      .map((id) => byId.get(id))
      .filter((centre): centre is HelpCentre => centre !== undefined);
  }, [reply]);

  return (
    <VaultPanel>
      <header className="pt-safe sticky top-0 z-20 flex items-center justify-between gap-2 rounded-3xl bg-app-primary px-4 pb-3 text-app-primary-on shadow-app-header">
        <Button variant="onPrimary" onClick={onBack} data-testid="assistant-back">
          Back
        </Button>
        <h2 className="text-lg font-semibold text-app-primary-on">Support Guide (AI)</h2>
        <Button
          variant="onPrimary"
          onClick={handleLock}
          aria-label="Lock vault and return to calculator"
          data-testid="private-area-lock"
        >
          Lock now
        </Button>
      </header>

      {offline ? (
        <Card>
          <p
            role="status"
            data-testid="assistant-offline-banner"
            className="text-sm font-medium text-app-danger"
          >
            You are offline. The AI guide requires an internet connection.
          </p>
          <p className="pt-1 text-xs text-app-secondary">
            Your local Zimbabwe Help Centres directory, SOS tools, Diary, and Evidence Vault remain
            available offline.
          </p>
          <Button
            variant="secondary"
            size="sm"
            className="mt-3"
            onClick={onOpenHelpCentres}
            data-testid="assistant-offline-help-btn"
          >
            Open local Help Centres
          </Button>
        </Card>
      ) : serviceUnavailable ? (
        <Card>
          <div data-testid="assistant-unavailable-banner" className="flex flex-col gap-2">
            <CardHeading>AI Support Guide currently unavailable</CardHeading>
            <p className="text-sm text-app-secondary">{describeUnavailableReason(readiness)}</p>
            <p className="text-xs text-app-secondary">
              Your local verified Zimbabwe Help Centres directory, SOS preparation, Diary, and
              Evidence Vault remain fully available without AI.
            </p>
            <div>
              <Button
                variant="primary"
                size="sm"
                onClick={onOpenHelpCentres}
                data-testid="assistant-unavailable-help-btn"
              >
                Open verified Help Centres
              </Button>
            </div>
          </div>
        </Card>
      ) : null}

      {!disclosureAccepted ? (
        <Card>
          <div data-testid="assistant-consent-card" className="flex flex-col gap-3">
            <CardHeading>Before using the AI Support Guide</CardHeading>
            <p className="text-sm text-app-secondary">
              This optional guide sends the question you type to an external AI service (
              <strong>CAIMEx</strong>) to generate general support information.
            </p>
            <ul className="list-disc space-y-1.5 pl-5 text-xs text-app-secondary">
              <li>
                <strong>External processing:</strong> We cannot guarantee zero data retention or
                complete confidentiality on external AI providers. Avoid typing your real name,
                phone numbers, home address, or identifying details.
              </li>
              <li>
                <strong>Private vault stays private:</strong> Your diary entries, evidence files,
                trusted contacts, GPS location, and PIN are never sent.
              </li>
              <li>
                <strong>No saved chat history:</strong> Each question is sent on its own after
                explicit confirmation, and nothing here is saved to device storage. Locking clears
                this screen.
              </li>
              <li>
                <strong>Information only:</strong> This guide is not police, legal counsel, medical
                care, or a counsellor, and never dispatches emergency help.
              </li>
            </ul>

            <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-2xl border border-app-border bg-app-surface-muted px-3 py-2.5">
              <input
                type="checkbox"
                checked={disclosureChecked}
                onChange={(event) => setDisclosureChecked(event.target.checked)}
                data-testid="assistant-consent-checkbox"
                className="mt-0.5 h-4 w-4 shrink-0 accent-app-primary"
              />
              <span className="text-sm text-app-text">
                I understand that only the message I choose to submit will be sent to an external
                AI service, and I choose to continue.
              </span>
            </label>

            <div className="flex flex-col gap-2 sm:flex-row">
              <Button
                variant="primary"
                disabled={!disclosureChecked || serviceUnavailable}
                onClick={() => setDisclosureAccepted(true)}
                data-testid="assistant-consent-accept"
              >
                Continue to Support Guide
              </Button>
              <Button
                variant="secondary"
                onClick={onOpenHelpCentres}
                data-testid="assistant-open-help"
              >
                Use offline Help Centres instead
              </Button>
            </div>
          </div>
        </Card>
      ) : (
        <>
          <Card>
            <form onSubmit={handleSubmit} className="flex flex-col gap-3" data-testid="assistant-form">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardHeading>Ask a support question</CardHeading>
                <div role="group" aria-label="Response language" className="flex gap-1">
                  {SUPPORT_LANGUAGES.map((item) => (
                    <button
                      key={item.code}
                      type="button"
                      onClick={() => setLanguage(item.code)}
                      aria-pressed={language === item.code}
                      data-testid={`assistant-lang-${item.code}`}
                      className={
                        language === item.code
                          ? 'min-h-11 rounded-2xl bg-app-primary px-3 text-xs font-semibold text-app-primary-on'
                          : 'min-h-11 rounded-2xl border border-app-border bg-app-surface-muted px-3 text-xs font-medium text-app-secondary hover:bg-app-surface'
                      }
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5" aria-label="Example support topics">
                {STARTER_TOPICS.map((topic) => (
                  <button
                    key={topic.label}
                    type="button"
                    disabled={busy || serviceUnavailable}
                    onClick={() => {
                      setMessage(topic.prompt);
                      setError(null);
                    }}
                    className="min-h-11 rounded-2xl border border-app-border bg-app-surface-muted px-3 py-1.5 text-left text-xs text-app-secondary transition-colors hover:bg-app-primary-soft hover:text-app-text disabled:opacity-50"
                  >
                    {topic.label}
                  </button>
                ))}
              </div>

              <label htmlFor="assistant-input" className="flex flex-col gap-1">
                <span className="text-xs font-medium text-app-secondary">
                  Your question (sent alone without history — avoid names or addresses)
                </span>
                <textarea
                  id="assistant-input"
                  data-testid="assistant-input"
                  rows={4}
                  maxLength={MAX_ASSISTANT_MESSAGE_LENGTH}
                  value={message}
                  onChange={(event) => {
                    setMessage(event.target.value.slice(0, MAX_ASSISTANT_MESSAGE_LENGTH));
                    setError(null);
                  }}
                  placeholder="Ask about support services in Zimbabwe, safety planning, or preparing questions for a counsellor..."
                  className="w-full rounded-2xl border border-app-border bg-app-surface-muted p-3 text-sm text-app-text"
                />
              </label>

              <div className="flex items-center justify-between gap-2 text-xs text-app-secondary">
                <span>
                  {message.length}/{MAX_ASSISTANT_MESSAGE_LENGTH} characters
                </span>
                <span>Nothing is stored on this device.</span>
              </div>

              <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-2xl border border-app-border bg-app-surface-muted px-3 py-2">
                <input
                  type="checkbox"
                  checked={submitConsent}
                  disabled={busy || offline || serviceUnavailable}
                  onChange={(event) => {
                    setSubmitConsent(event.target.checked);
                    setError(null);
                  }}
                  data-testid="assistant-submit-consent"
                  className="mt-0.5 h-4 w-4 shrink-0 accent-app-primary"
                />
                <span className="text-xs text-app-text">
                  I consent to sending only this message to the external AI service (CAIMEx).
                </span>
              </label>

              {error === null ? null : (
                <div
                  role="alert"
                  data-testid="assistant-error"
                  className="flex flex-col gap-2 rounded-2xl bg-app-danger-soft px-3.5 py-2.5 text-xs text-app-text"
                >
                  <p>{error}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={busy || offline || serviceUnavailable || !submitConsent}
                      onClick={() => void sendQuestion()}
                      data-testid="assistant-retry"
                    >
                      Try again
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={onOpenHelpCentres}
                    >
                      Open Help Centres
                    </Button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <Button
                  type="submit"
                  variant="primary"
                  disabled={
                    busy ||
                    offline ||
                    serviceUnavailable ||
                    !submitConsent ||
                    message.trim().length === 0
                  }
                  data-testid="assistant-submit"
                >
                  {busy ? 'Getting support info…' : 'Send question'}
                </Button>
                {reply !== null || message.length > 0 ? (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => {
                      setMessage('');
                      setReply(null);
                      setError(null);
                      setSubmitConsent(false);
                    }}
                    data-testid="assistant-clear"
                  >
                    Clear screen
                  </Button>
                ) : null}
              </div>
            </form>
          </Card>

          {reply === null ? null : (
            <Card>
              <div data-testid="assistant-response" className="flex flex-col gap-3">
                <CardHeading>Support information</CardHeading>

                {reply.urgent && reply.urgentNotice !== null ? (
                  <p
                    role="alert"
                    data-testid="assistant-urgent-banner"
                    className="rounded-2xl border border-app-danger bg-app-danger-soft px-3.5 py-2.5 text-xs font-semibold text-app-text"
                  >
                    {reply.urgentNotice}
                  </p>
                ) : null}

                <div
                  data-testid="assistant-reply-text"
                  className="whitespace-pre-line text-sm leading-relaxed text-app-text"
                >
                  {reply.reply}
                </div>

                {reply.strippedUnverifiedNumbers ? (
                  <p
                    data-testid="assistant-sanitized-note"
                    className="rounded-2xl bg-app-surface-muted px-3 py-2 text-xs text-app-secondary"
                  >
                    One or more unverified numbers were removed automatically. Use only verified
                    contacts from the local directory below.
                  </p>
                ) : null}

                {groundedOrganisations.length > 0 ? (
                  <section aria-label="Matched support organisations" className="flex flex-col gap-2 pt-1">
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-app-secondary">
                      Verified Zimbabwe directory matches
                    </h4>
                    <ul className="flex flex-col gap-2" data-testid="assistant-grounded-orgs">
                      {groundedOrganisations.map((centre) => (
                        <GroundedOrganisationCard key={centre.id} centre={centre} now={now} />
                      ))}
                    </ul>
                  </section>
                ) : null}

                <p
                  data-testid="assistant-disclaimer"
                  className="border-t border-app-border pt-2 text-xs text-app-secondary"
                >
                  {reply.disclaimer}
                </p>
              </div>
            </Card>
          )}
        </>
      )}
    </VaultPanel>
  );
}
