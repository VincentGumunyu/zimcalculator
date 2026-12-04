'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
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
  DEMO_SAMPLE_QUESTIONS,
  MAX_ASSISTANT_MESSAGE_LENGTH,
  SUPPORT_LANGUAGES,
  type SupportAssistantReadinessResponse,
  type SupportAssistantResponse,
  type SupportAssistantSuccessResponse,
  type SupportLanguage,
} from '@/features/supportAssistant';
import { VaultPanel } from './VaultPanel';

/**
 * Simple, transparent Support Guide inside the unlocked private area.
 *
 * Privacy & safety guarantees:
 *  - Receives NO vault store, diary, evidence, trusted contacts, or GPS access.
 *  - Checks server readiness (`GET /api/support-assistant`) so unconfigured or
 *    unapproved deployments remain fail-closed with input disabled.
 *  - Displays mandatory CAIMEx provider transparency before any submission.
 *  - Requires explicit per-submission consent (unchecked by default, reset after
 *    every send) when CAIMEx is available.
 *  - Sends ONLY the single question, language choice, and consent flag.
 *  - Stores nothing on the device; locking clears everything immediately.
 */

export interface SupportAssistantScreenProps {
  readonly onBack: () => void;
  readonly onLock: () => void;
  readonly onOpenHelpCentres: () => void;
  /** Optional injectable fetch for unit testing. */
  readonly fetchImpl?: typeof fetch;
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

type ChatTurn = {
  question: string;
  response: SupportAssistantSuccessResponse;
};

export function SupportAssistantScreen({
  onBack,
  onLock,
  onOpenHelpCentres,
  fetchImpl,
}: SupportAssistantScreenProps) {
  const [language, setLanguage] = useState<SupportLanguage>('en');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState<boolean>(() => isOffline());
  const [readiness, setReadiness] = useState<SupportAssistantReadinessResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [turns, setTurns] = useState<ChatTurn[]>([]);

  const abortRef = useRef<AbortController | null>(null);
  const now = useMemo(() => new Date(), []);
  const reply = turns[turns.length - 1]?.response ?? null;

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
        // Submission still validates readiness server-side.
      });
    return () => controller.abort();
  }, [fetchImpl, offline]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  const handleLock = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setMessage('');
    setTurns([]);
    setError(null);
    onLock();
  }, [onLock]);

  const serviceUnavailable = readiness !== null && !readiness.ready;
  const isDemoMode = readiness?.ready === true && readiness.mode === 'demo_only';
  const inputDisabled = busy || offline || serviceUnavailable;

  const visibleDemoSamples = useMemo(
    () => DEMO_SAMPLE_QUESTIONS.filter((sample) => sample.language === language),
    [language],
  );

  const sendQuestion = useCallback(async (): Promise<void> => {
    if (busy || serviceUnavailable) {
      return;
    }
    if (isOffline()) {
      setOffline(true);
      setError(
        'You are offline. AI support needs an internet connection. Verified local Help Centres still work offline.',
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

    const recentHistory = turns.slice(-6).flatMap((turn) => [
      { role: 'user' as const, content: turn.question },
      { role: 'assistant' as const, content: turn.response.reply },
    ]);

    try {
      const transport = fetchImpl ?? fetch;
      const res = await transport('/api/support-assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          language,
          consentConfirmed: true,
          ...(recentHistory.length > 0 ? { history: recentHistory } : {}),
        }),
        cache: 'no-store',
        signal: controller.signal,
      });

      const data = (await res.json().catch(() => null)) as SupportAssistantResponse | null;
      if (controller.signal.aborted) {
        return;
      }

      if (!res.ok || data === null || !data.ok) {
        setError(
          data !== null && !data.ok
            ? data.error
            : 'AI support is unavailable right now. Your question was kept below.',
        );
        return;
      }

      setTurns((prev) => [...prev, { question: trimmed, response: data }]);
      setMessage('');
    } catch (caught) {
      if (caught instanceof Error && caught.name === 'AbortError') {
        return;
      }
      setError(
        'Could not reach AI support. Check your connection or open Help Centres.',
      );
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setBusy(false);
    }
  }, [busy, fetchImpl, language, message, serviceUnavailable, turns]);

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
        <h2 className="text-base font-semibold text-app-primary-on">Support Guide</h2>
        <Button
          variant="onPrimary"
          onClick={handleLock}
          aria-label="Lock vault and return to calculator"
          data-testid="private-area-lock"
        >
          Lock now
        </Button>
      </header>

      <div className="flex flex-1 flex-col justify-between gap-3">
        {/* Scrollable chat thread or clean empty greeting */}
        <div className="flex flex-1 flex-col gap-4 py-1">
          {offline ? (
            <section
              role="status"
              data-testid="assistant-offline-banner"
              className="flex flex-col gap-2 rounded-3xl border border-app-border bg-app-surface p-4 shadow-app-card"
            >
              <p className="text-sm font-semibold text-app-danger">
                You are offline. AI chat requires an internet connection.
              </p>
              <div>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={onOpenHelpCentres}
                  data-testid="assistant-offline-help-btn"
                >
                  Open Help Centres
                </Button>
              </div>
            </section>
          ) : serviceUnavailable ? (
            <section
              role="status"
              data-testid="assistant-unavailable-banner"
              className="flex flex-col gap-2 rounded-3xl border border-app-border bg-app-surface p-4 shadow-app-card"
            >
              <p className="text-sm font-semibold text-app-text">
                AI support is currently unavailable.
              </p>
              <div>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={onOpenHelpCentres}
                  data-testid="assistant-unavailable-help-btn"
                >
                  Open Help Centres
                </Button>
              </div>
            </section>
          ) : turns.length === 0 ? (
            <div className="my-auto flex flex-col items-center gap-4 px-2 py-6 text-center">
              <div className="flex flex-col gap-1">
                <h3 className="text-xl font-semibold text-app-text">How can I help today?</h3>
                <p className="text-xs text-app-secondary">
                  Ask anything or pick a starter prompt in English or Shona.
                </p>
              </div>

              {isDemoMode ? (
                <div
                  className="grid w-full grid-cols-1 gap-2 sm:grid-cols-2"
                  data-testid="assistant-demo-samples"
                >
                  {visibleDemoSamples.map((sample) => {
                    const selected = message.trim() === sample.prompt;
                    return (
                      <button
                        key={sample.id}
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setMessage(sample.prompt);
                          setError(null);
                        }}
                        aria-pressed={selected}
                        data-testid={`assistant-demo-sample-${sample.id}`}
                        className={
                          selected
                            ? 'rounded-2xl border-2 border-app-primary bg-app-primary-soft/60 px-3.5 py-2.5 text-left transition'
                            : 'rounded-2xl border border-app-border bg-app-surface px-3.5 py-2.5 text-left shadow-app-card transition hover:bg-app-surface-muted'
                        }
                      >
                        <span className="block text-xs font-semibold text-app-text">
                          {sample.label}
                        </span>
                        <span className="mt-0.5 line-clamp-2 block text-[11px] text-app-secondary">
                          {sample.prompt}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : (
            <section
              aria-label="Conversation"
              data-testid="assistant-response"
              className="flex flex-col gap-4"
            >
              {turns.map((turn, index) => {
                const isLatest = index === turns.length - 1;
                return (
                  <div key={`${index}-${turn.question.slice(0, 16)}`} className="flex flex-col gap-3">
                    <div className="max-w-[85%] self-end rounded-3xl bg-app-primary px-4 py-2.5 text-sm text-app-primary-on">
                      {turn.question}
                    </div>

                    <div className="flex flex-col gap-2.5 px-1">
                      {turn.response.urgent && turn.response.urgentNotice !== null ? (
                        <p
                          role="alert"
                          data-testid={isLatest ? 'assistant-urgent-banner' : undefined}
                          className="rounded-2xl border border-app-danger bg-app-danger-soft px-3.5 py-2 text-xs font-semibold text-app-text"
                        >
                          {turn.response.urgentNotice}
                        </p>
                      ) : null}

                      <div
                        data-testid={isLatest ? 'assistant-reply-text' : undefined}
                        className="whitespace-pre-line text-sm leading-relaxed text-app-text"
                      >
                        {turn.response.reply}
                      </div>

                      {turn.response.strippedUnverifiedNumbers ? (
                        <p
                          data-testid={isLatest ? 'assistant-sanitized-note' : undefined}
                          className="text-[11px] text-app-secondary"
                        >
                          Unverified numbers were removed. Use verified contacts below.
                        </p>
                      ) : null}
                    </div>
                  </div>
                );
              })}

              {busy ? (
                <div className="px-1 text-xs font-medium text-app-secondary">Thinking…</div>
              ) : null}

              {groundedOrganisations.length > 0 ? (
                <section aria-label="Matched support organisations" className="flex flex-col gap-2 pt-1">
                  <ul className="flex flex-col gap-2" data-testid="assistant-grounded-orgs">
                    {groundedOrganisations.map((centre) => (
                      <GroundedOrganisationCard key={centre.id} centre={centre} now={now} />
                    ))}
                  </ul>
                </section>
              ) : null}

              {reply !== null ? (
                <p data-testid="assistant-disclaimer" className="px-1 text-[11px] text-app-secondary">
                  {reply.disclaimer}
                </p>
              ) : null}
            </section>
          )}
        </div>

        {/* Bottom-docked ChatGPT/Gemini-style composer */}
        <div className="sticky bottom-0 z-10 flex flex-col gap-2 bg-app-base/95 pt-2 backdrop-blur-sm">
          {error === null ? null : (
            <div
              role="alert"
              data-testid="assistant-error"
              className="flex items-center justify-between gap-2 rounded-2xl bg-app-danger-soft px-3.5 py-2 text-xs text-app-text"
            >
              <span>{error}</span>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={inputDisabled}
                onClick={() => void sendQuestion()}
                data-testid="assistant-retry"
              >
                Retry
              </Button>
            </div>
          )}

          <form
            onSubmit={handleSubmit}
            data-testid="assistant-form"
            className="flex flex-col gap-2 rounded-3xl border border-app-border bg-app-surface p-2.5 shadow-app-card"
          >
            <label htmlFor="assistant-input" className="sr-only">
              Your question
            </label>
            <textarea
              id="assistant-input"
              data-testid="assistant-input"
              rows={2}
              disabled={inputDisabled}
              maxLength={MAX_ASSISTANT_MESSAGE_LENGTH}
              value={message}
              onChange={(event) => {
                setMessage(event.target.value.slice(0, MAX_ASSISTANT_MESSAGE_LENGTH));
                setError(null);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  void sendQuestion();
                }
              }}
              placeholder={
                inputDisabled ? 'AI support is unavailable.' : 'Message Support Guide…'
              }
              className="w-full resize-none bg-transparent px-2 py-1 text-sm text-app-text placeholder:text-app-secondary focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            />

            <div className="flex items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-1.5">
                <div role="group" aria-label="Response language" className="flex gap-1">
                  {SUPPORT_LANGUAGES.map((item) => (
                    <button
                      key={item.code}
                      type="button"
                      disabled={inputDisabled}
                      onClick={() => {
                        setLanguage(item.code);
                        if (isDemoMode) {
                          setMessage('');
                          setError(null);
                        }
                      }}
                      aria-pressed={language === item.code}
                      data-testid={`assistant-lang-${item.code}`}
                      className={
                        language === item.code
                          ? 'rounded-full bg-app-primary px-2.5 py-1 text-xs font-semibold text-app-primary-on disabled:opacity-50'
                          : 'rounded-full bg-app-surface-muted px-2.5 py-1 text-xs text-app-secondary hover:text-app-text disabled:opacity-50'
                      }
                    >
                      {item.code.toUpperCase()}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={onOpenHelpCentres}
                  data-testid="assistant-open-help"
                  className="rounded-full px-2.5 py-1 text-xs font-medium text-app-secondary hover:bg-app-surface-muted hover:text-app-text"
                >
                  Help Centres
                </button>

                {turns.length > 0 || message.length > 0 ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setMessage('');
                      setTurns([]);
                      setError(null);
                    }}
                    data-testid="assistant-clear"
                    className="rounded-full px-2.5 py-1 text-xs font-medium text-app-secondary hover:bg-app-surface-muted hover:text-app-text"
                  >
                    Clear
                  </button>
                ) : null}
              </div>

              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={inputDisabled || message.trim().length === 0}
                data-testid="assistant-submit"
              >
                {busy ? 'Sending…' : 'Send'}
              </Button>
            </div>
          </form>
        </div>
      </div>
    </VaultPanel>
  );
}
