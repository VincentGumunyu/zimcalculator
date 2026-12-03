import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SupportAssistantScreen } from '@/components/privateArea/SupportAssistantScreen';

function makeReadyFetch(postHandler: (init?: RequestInit) => Promise<Response>): typeof fetch {
  return vi.fn().mockImplementation(async (_url: unknown, init?: RequestInit) => {
    if (!init || init.method === 'GET') {
      return new Response(
        JSON.stringify({
          ready: true,
          configured: true,
          modelConfigured: true,
          modelApproved: true,
          reasonCode: 'ready',
          provider: 'caimex',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return postHandler(init);
  }) as unknown as typeof fetch;
}

describe('SupportAssistantScreen', () => {
  it('requires explicit consent before EVERY independent submission and never persists consent or replies to storage', async () => {
    const postSpy = vi.fn().mockImplementation(async () =>
      new Response(
        JSON.stringify({
          ok: true,
          reply: 'Musasa provides free confidential support.',
          language: 'en',
          urgent: false,
          urgentNotice: null,
          recommendedOrganisationIds: ['musasa', 'national-gbv-call-centre'],
          strippedUnverifiedNumbers: false,
          disclaimer: 'Informational only.',
          providerMeta: { provider: 'caimex', model: 'verified-test/model' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const fetchSpy = makeReadyFetch(postSpy);
    const onLock = vi.fn();

    render(
      <SupportAssistantScreen
        onBack={vi.fn()}
        onLock={onLock}
        onOpenHelpCentres={vi.fn()}
        fetchImpl={fetchSpy}
      />,
    );

    expect(screen.getByTestId('assistant-consent-card')).toBeVisible();
    expect(screen.getByTestId('assistant-consent-card')).toHaveTextContent(
      /cannot guarantee zero data retention/i,
    );
    expect(screen.getByTestId('assistant-consent-accept')).toBeDisabled();

    fireEvent.click(screen.getByTestId('assistant-consent-checkbox'));
    fireEvent.click(screen.getByTestId('assistant-consent-accept'));

    expect(screen.getByTestId('assistant-form')).toBeVisible();
    fireEvent.change(screen.getByTestId('assistant-input'), {
      target: { value: 'What support organisations exist in Zimbabwe?' },
    });

    // Submit stays disabled until per-submission consent is explicitly checked.
    expect(screen.getByTestId('assistant-submit-consent')).not.toBeChecked();
    expect(screen.getByTestId('assistant-submit')).toBeDisabled();

    fireEvent.click(screen.getByTestId('assistant-submit-consent'));
    expect(screen.getByTestId('assistant-submit')).toBeEnabled();
    fireEvent.click(screen.getByTestId('assistant-submit'));

    await waitFor(() => expect(screen.getByTestId('assistant-response')).toBeVisible());

    // Only single message + language + explicit consent was sent.
    expect(postSpy).toHaveBeenCalledTimes(1);
    const sentPayload = JSON.parse(String((postSpy.mock.calls[0]?.[0] as RequestInit).body));
    expect(sentPayload).toEqual({
      message: 'What support organisations exist in Zimbabwe?',
      language: 'en',
      consentConfirmed: true,
    });

    // Per-submission consent MUST reset automatically so a 2nd independent message requires fresh consent.
    expect(screen.getByTestId('assistant-submit-consent')).not.toBeChecked();
    fireEvent.change(screen.getByTestId('assistant-input'), {
      target: { value: 'Second independent question' },
    });
    expect(screen.getByTestId('assistant-submit')).toBeDisabled();

    // Grounded directory shows verified links for Musasa and withholds links for pending National GBV Call Centre.
    expect(screen.getByTestId('assistant-org-musasa')).toBeVisible();
    expect(screen.getByTestId('assistant-org-contact-musasa-econet')).toHaveAttribute(
      'href',
      'tel:08080074',
    );
    expect(screen.getByTestId('assistant-org-national-gbv-call-centre')).toBeVisible();
    expect(screen.getByTestId('assistant-org-pending-national-gbv-call-centre')).toBeVisible();

    // Zero data written to localStorage.
    expect(window.localStorage.length).toBe(0);

    // Locking clears state and invokes onLock.
    fireEvent.click(screen.getByTestId('private-area-lock'));
    expect(onLock).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('assistant-response')).toBeNull();
  });

  it('clearly reports when CAIMEx is unconfigured or model is unapproved and keeps Help Centres usable', async () => {
    const onOpenHelp = vi.fn();
    const unapprovedFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          ready: false,
          configured: true,
          modelConfigured: true,
          modelApproved: false,
          reasonCode: 'model_not_approved',
          provider: 'caimex',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    ) as unknown as typeof fetch;

    render(
      <SupportAssistantScreen
        onBack={vi.fn()}
        onLock={vi.fn()}
        onOpenHelpCentres={onOpenHelp}
        fetchImpl={unapprovedFetch}
      />,
    );

    await waitFor(() =>
      expect(screen.getByTestId('assistant-unavailable-banner')).toBeVisible(),
    );
    expect(screen.getByTestId('assistant-unavailable-banner')).toHaveTextContent(
      /has not been approved/i,
    );
    expect(screen.queryByTestId('assistant-response')).toBeNull();

    // Continue button stays disabled when service is unavailable.
    fireEvent.click(screen.getByTestId('assistant-consent-checkbox'));
    expect(screen.getByTestId('assistant-consent-accept')).toBeDisabled();

    fireEvent.click(screen.getByTestId('assistant-unavailable-help-btn'));
    expect(onOpenHelp).toHaveBeenCalledTimes(1);
  });

  it('disables AI submission when offline and keeps local Help Centres reachable without fake responses', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const fetchSpy = vi.fn();
    const onOpenHelp = vi.fn();

    render(
      <SupportAssistantScreen
        onBack={vi.fn()}
        onLock={vi.fn()}
        onOpenHelpCentres={onOpenHelp}
        fetchImpl={fetchSpy}
      />,
    );

    expect(screen.getByTestId('assistant-offline-banner')).toBeVisible();
    fireEvent.click(screen.getByTestId('assistant-consent-checkbox'));
    fireEvent.click(screen.getByTestId('assistant-consent-accept'));

    fireEvent.change(screen.getByTestId('assistant-input'), {
      target: { value: 'Safety planning tips' },
    });
    expect(screen.getByTestId('assistant-submit')).toBeDisabled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(screen.queryByTestId('assistant-response')).toBeNull();

    fireEvent.click(screen.getByTestId('assistant-offline-help-btn'));
    expect(onOpenHelp).toHaveBeenCalledTimes(1);
  });

  it('preserves unsent message on provider failure and offers honest retry without fake replies', async () => {
    let attempt = 0;
    const fetchSpy = makeReadyFetch(async () => {
      attempt += 1;
      if (attempt === 1) {
        return new Response(
          JSON.stringify({
            ok: false,
            code: 'provider_policy_unverified',
            error: 'Provider policy verification failed.',
          }),
          { status: 503, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          ok: true,
          reply: 'Here are calm safety planning ideas.',
          language: 'en',
          urgent: true,
          urgentNotice: 'Seek immediate human assistance if in danger.',
          recommendedOrganisationIds: ['musasa'],
          strippedUnverifiedNumbers: false,
          disclaimer: 'Informational only.',
          providerMeta: { provider: 'caimex', model: 'verified-test/model' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    render(
      <SupportAssistantScreen
        onBack={vi.fn()}
        onLock={vi.fn()}
        onOpenHelpCentres={vi.fn()}
        fetchImpl={fetchSpy}
      />,
    );

    fireEvent.click(screen.getByTestId('assistant-consent-checkbox'));
    fireEvent.click(screen.getByTestId('assistant-consent-accept'));

    fireEvent.change(screen.getByTestId('assistant-input'), {
      target: { value: 'I am in immediate danger right now' },
    });
    fireEvent.click(screen.getByTestId('assistant-submit-consent'));
    fireEvent.click(screen.getByTestId('assistant-submit'));

    await waitFor(() => expect(screen.getByTestId('assistant-error')).toBeVisible());
    // Unsent message is preserved so the user never has to retype it.
    expect(screen.getByTestId('assistant-input')).toHaveValue('I am in immediate danger right now');
    expect(screen.queryByTestId('assistant-response')).toBeNull();

    // Retry succeeds and displays urgent safety banner.
    fireEvent.click(screen.getByTestId('assistant-retry'));
    await waitFor(() => expect(screen.getByTestId('assistant-response')).toBeVisible());
    expect(screen.getByTestId('assistant-urgent-banner')).toBeVisible();
  });
});
