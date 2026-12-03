import { describe, expect, it } from 'vitest';
import { HELP_CENTRES } from '@/features/privateArea/help';
import {
  MAX_ASSISTANT_MESSAGE_LENGTH,
  buildSupportAssistantSystemPrompt,
  buildVerifiedDirectoryPromptContext,
  detectUrgentSafetyNeed,
  sanitizeUnverifiedContactClaims,
  selectGroundedOrganisationIds,
  validateAssistantRequest,
} from '@/features/supportAssistant';

describe('support assistant request validation', () => {
  it('accepts a valid single-turn consented request', () => {
    const result = validateAssistantRequest({
      message: 'What support options exist in Zimbabwe?',
      language: 'en',
      consentConfirmed: true,
    });
    expect(result).toEqual({
      ok: true,
      data: {
        message: 'What support options exist in Zimbabwe?',
        language: 'en',
        consentConfirmed: true,
      },
    });
  });

  it('rejects requests without explicit consent', () => {
    const missing = validateAssistantRequest({ message: 'Hello' });
    expect(missing).toMatchObject({ ok: false, status: 403, code: 'consent_required' });

    const falseConsent = validateAssistantRequest({ message: 'Hello', consentConfirmed: false });
    expect(falseConsent).toMatchObject({ ok: false, status: 403, code: 'consent_required' });
  });

  it('rejects oversized messages and empty messages', () => {
    const empty = validateAssistantRequest({ message: '   ', consentConfirmed: true });
    expect(empty).toMatchObject({ ok: false, status: 400, code: 'invalid_request' });

    const tooLong = validateAssistantRequest({
      message: 'a'.repeat(MAX_ASSISTANT_MESSAGE_LENGTH + 1),
      consentConfirmed: true,
    });
    expect(tooLong).toMatchObject({ ok: false, status: 413, code: 'payload_too_large' });
  });

  it('rejects requests carrying conversation history or private vault fields', () => {
    for (const extraField of [
      { history: [{ role: 'user', content: 'prev' }] },
      { diary: 'my private note' },
      { evidence: ['file.png'] },
      { contacts: ['+263771234567'] },
      { location: '-17.82, 31.05' },
      { pin: '482193' },
    ]) {
      const result = validateAssistantRequest({
        message: 'Help me plan safely',
        language: 'en',
        consentConfirmed: true,
        ...extraField,
      });
      expect(result).toMatchObject({ ok: false, status: 400, code: 'invalid_request' });
    }
  });
});

describe('support assistant grounding and safety boundaries', () => {
  it('builds a system prompt grounded strictly on local verified directory entries and survivor safety rules', () => {
    const enPrompt = buildSupportAssistantSystemPrompt('en', HELP_CENTRES);
    expect(enPrompt).toContain('Never blame, shame, or pressure');
    expect(enPrompt).toContain('Never claim to be a police officer, lawyer, doctor');
    expect(enPrompt).toContain('NEVER invent phone numbers');
    expect(enPrompt).toContain('[musasa] Musasa Project (VERIFIED)');
    expect(enPrompt).toContain('08080074');
    expect(enPrompt).toContain('[national-gbv-call-centre]');
    expect(enPrompt).toContain('Do NOT provide any phone number');

    const snPrompt = buildSupportAssistantSystemPrompt('sn', HELP_CENTRES);
    expect(snPrompt).toContain('Shona (chiShona)');

    const ctx = buildVerifiedDirectoryPromptContext(HELP_CENTRES);
    expect(ctx).toContain('116');
    expect(ctx).not.toContain('575');
  });

  it('keeps verified directory numbers while stripping hallucinated or unverified numbers', () => {
    const cleanReply = 'You can contact Musasa on 08080074 or Childline on 116.';
    expect(sanitizeUnverifiedContactClaims(cleanReply, HELP_CENTRES)).toEqual({
      text: cleanReply,
      strippedUnverifiedNumbers: false,
    });

    const hallucinated =
      'Call the hotline on +263 77 999 0000 or dial 575 or 999 right away, or Musasa on 08080074.';
    const result = sanitizeUnverifiedContactClaims(hallucinated, HELP_CENTRES);
    expect(result.strippedUnverifiedNumbers).toBe(true);
    expect(result.text).toContain('08080074');
    expect(result.text).not.toContain('999 0000');
    expect(result.text).not.toContain('575');
    expect(result.text).not.toContain('999');
  });

  it('detects urgent physical danger and urgent medical/assault cues in English and Shona', () => {
    expect(detectUrgentSafetyNeed('I am in immediate danger right now')).toBe(true);
    expect(detectUrgentSafetyNeed('Someone assaulted me tonight, do I need PEP within 72 hours?')).toBe(
      true,
    );
    expect(detectUrgentSafetyNeed('Ndiri munjodzi izvozvi')).toBe(true);
    expect(detectUrgentSafetyNeed('What questions should I ask a counsellor?')).toBe(false);
  });

  it('grounds organisation recommendations strictly to existing local directory IDs', () => {
    const legalMatches = selectGroundedOrganisationIds(
      'How do I get a protection order in Zimbabwe?',
      'Zimbabwe Women Lawyers Association can help, or Fake Shelter International.',
      HELP_CENTRES,
    );
    expect(legalMatches).toContain('zwla');
    expect(legalMatches.every((id) => HELP_CENTRES.some((c) => c.id === id))).toBe(true);

    const medicalMatches = selectGroundedOrganisationIds(
      'Where can someone get medical care after a sexual assault?',
      'Adult Rape Clinic provides confidential care.',
      HELP_CENTRES,
    );
    expect(medicalMatches).toContain('adult-rape-clinic');
  });
});
