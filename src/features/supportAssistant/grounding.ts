/**
 * Safety rules, urgent-situation detection, directory grounding, and
 * anti-hallucination contact sanitisation for the AI support assistant.
 *
 * Every actionable organisation recommendation is grounded strictly against
 * the local verified Zimbabwe directory (`HELP_CENTRES`). The AI model is
 * never trusted to invent phone numbers, addresses, or emergency services.
 */

import { normaliseNumber } from '@/features/emergency/types';
import {
  HELP_CENTRES,
  getActionableContacts,
  getActionableWebsite,
  getEffectiveVerificationStatus,
  type HelpCentre,
} from '@/features/privateArea/help';
import type { SupportLanguage } from './types';

export const ASSISTANT_DISCLAIMER =
  'This AI guide shares general support information only. It is not a police officer, lawyer, doctor, or counsellor, and cannot guarantee safety or confidentiality.';

export const URGENT_SAFETY_NOTICE =
  'If you are in immediate physical danger or need urgent medical care, please seek human help right away using a verified helpline below or someone you trust.';

const URGENT_PATTERNS: readonly RegExp[] = [
  /\b(in danger|immediate danger|right now|hurt me|hitting me|beating me|choking|strangling|weapon|knife|gun|kill me|suicide|end my life)\b/i,
  /\b(bleeding|unconscious|broken bone|head injury|urgent medical|emergency medical)\b/i,
  /\b(raped|sexual assault|assaulted today|assaulted tonight|within 72 hours|pep\b|post[- ]exposure)\b/i,
  /\b(ndiri munjodzi|munjodzi|rubatsiro rwechimbi|ndarohwa izvozvi|ndabatwa chibharo|kurohwa izvozvi)\b/i,
];

const TOPIC_ORG_HINTS: ReadonlyArray<{ readonly id: string; readonly pattern: RegExp }> = [
  {
    id: 'musasa',
    pattern: /\b(musasa|shelter|safe house|counselling|counseling|domestic violence|abuse|woman|women|husband|partner|mhuri|kushungurudzwa)\b/i,
  },
  {
    id: 'childline',
    pattern: /\b(childline|child|children|teen|minor|youth|school|under 18|mwana|vana)\b/i,
  },
  {
    id: 'adult-rape-clinic',
    pattern: /\b(adult rape clinic|\barc\b|rape|sexual assault|sexual violence|medical|clinic|hospital|72 hours|pep\b|parirenyatwa|chibharo|chipatara)\b/i,
  },
  {
    id: 'zwla',
    pattern: /\b(zwla|lawyer|legal|court|protection order|peace order|maintenance|custody|divorce|mutemo|dare)\b/i,
  },
  {
    id: 'police-vfu',
    pattern: /\b(police|victim friendly|\bvfu\b|\bzrp\b|report|statement|arrest|mapurisa)\b/i,
  },
  {
    id: 'national-gbv-call-centre',
    pattern: /\b(national gbv|ministry of women|call centre|call center)\b/i,
  },
];

/**
 * Formats the local Zimbabwe directory into a concise, read-only grounding
 * block for the model's system prompt. Only verified active details are
 * presented as confirmed contacts.
 */
export function buildVerifiedDirectoryPromptContext(
  centres: readonly HelpCentre[] = HELP_CENTRES,
  now: Date = new Date(),
): string {
  const lines: string[] = [];
  for (const centre of centres) {
    const status = getEffectiveVerificationStatus(centre, now);
    if (status === 'verified') {
      const contacts = getActionableContacts(centre, now);
      const contactSummary =
        contacts.length > 0
          ? contacts.map((c) => `${c.label}: ${c.value}`).join('; ')
          : 'No verified phone/SMS currently listed';
      const website = getActionableWebsite(centre, now);
      lines.push(
        `- [${centre.id}] ${centre.name} (VERIFIED): ${centre.description} Services: ${centre.services.join(', ')}. Contacts: ${contactSummary}.${centre.physicalAddress ? ` Address: ${centre.physicalAddress}.` : ''}${website ? ` Website: ${website}.` : ''}`,
      );
    } else {
      lines.push(
        `- [${centre.id}] ${centre.name} (${status.toUpperCase()}): ${centre.description} Do NOT provide any phone number, address, or website for this entry; explain it is pending verification.`,
      );
    }
  }
  return lines.join('\n');
}

/**
 * Builds the strict survivor-centred system prompt used on every single-turn
 * CAIMEx request.
 */
export function buildSupportAssistantSystemPrompt(
  language: SupportLanguage,
  centres: readonly HelpCentre[] = HELP_CENTRES,
  now: Date = new Date(),
): string {
  const languageInstruction =
    language === 'sn'
      ? 'Respond in clear, respectful, everyday Shona (chiShona). Keep sentences short and calm. If you are unsure of an accurate Shona translation for a specialised term, include the simple English term in parentheses rather than guessing.'
      : 'Respond in clear, plain, simple English with short paragraphs or bullet points.';

  return [
    'You are a calm, discreet, informational support guide inside a personal safety app for people in Zimbabwe affected by gender-based violence (GBV).',
    '',
    'STRICT SAFETY & ETHICS RULES:',
    '1. Be warm, respectful, calm, and completely non-judgmental.',
    '2. Never blame, shame, or pressure the user.',
    '3. Never tell a survivor they must report an incident or leave immediately; support their own choices and autonomy.',
    '4. Never make decisions on behalf of the user.',
    '5. Never claim to be a police officer, lawyer, doctor, or licensed counsellor, and never give a definitive legal or medical diagnosis.',
    '6. Never guarantee safety or confidentiality.',
    '7. NEVER invent phone numbers, short codes, WhatsApp numbers, physical addresses, websites, or organisations from memory. ONLY cite organisations and contact details explicitly listed as VERIFIED in the local directory below.',
    '8. If an organisation is listed as PENDING_VERIFICATION or UNVERIFIED, or if you do not know an answer, say so honestly instead of guessing.',
    '9. For imminent physical danger or urgent medical/sexual assault situations, give brief, calm guidance to seek immediate human help first and point to the relevant VERIFIED organisations below.',
    '10. Keep responses concise (under 180 words) so they are easy to read on a mobile screen.',
    '',
    `LANGUAGE: ${languageInstruction}`,
    '',
    'LOCAL ZIMBABWE SUPPORT DIRECTORY (ONLY AUTHORISED SOURCE FOR CONTACTS):',
    buildVerifiedDirectoryPromptContext(centres, now),
  ].join('\n');
}

/** Detects imminent physical danger or urgent medical/sexual assault signals. */
export function detectUrgentSafetyNeed(userMessage: string): boolean {
  return URGENT_PATTERNS.some((pattern) => pattern.test(userMessage));
}

/**
 * Collects the normalised set of verified phone/SMS numbers present in the
 * local directory so we can verify any phone-like string appearing in model output.
 */
function collectVerifiedNumbers(
  centres: readonly HelpCentre[],
  now: Date,
): ReadonlySet<string> {
  const allowed = new Set<string>();
  for (const centre of centres) {
    for (const contact of getActionableContacts(centre, now)) {
      const normalised = normaliseNumber(contact.value);
      const digitsOnly = normalised.replace(/^\+/, '');
      allowed.add(normalised);
      allowed.add(digitsOnly);
      // Also allow national 0-prefixed form of a verified +263 number (e.g., 0242... for +263242...)
      if (digitsOnly.startsWith('263') && digitsOnly.length > 6) {
        allowed.add(`0${digitsOnly.slice(3)}`);
      }
    }
  }
  return allowed;
}

const PHONE_CANDIDATE_PATTERN = /(?:\+?\d[\d\s()-]{6,}\d|\b(?:995|999|112|114|116|575|911)\b)/g;

/**
 * Removes any phone number or emergency short code in the model's reply that
 * does NOT match a verified, active, non-expired contact in the local directory.
 */
export function sanitizeUnverifiedContactClaims(
  replyText: string,
  centres: readonly HelpCentre[] = HELP_CENTRES,
  now: Date = new Date(),
): { readonly text: string; readonly strippedUnverifiedNumbers: boolean } {
  const verifiedNumbers = collectVerifiedNumbers(centres, now);
  let stripped = false;

  const sanitized = replyText.replace(PHONE_CANDIDATE_PATTERN, (match) => {
    const normalised = normaliseNumber(match);
    const digitsOnly = normalised.replace(/^\+/, '');
    // Ignore obvious non-phone years or plain 4-digit numbers unless matched as short code.
    if (digitsOnly.length < 3) {
      return match;
    }
    if (verifiedNumbers.has(normalised) || verifiedNumbers.has(digitsOnly)) {
      return match;
    }
    stripped = true;
    return '[unverified number removed — see verified directory below]';
  });

  return { text: sanitized, strippedUnverifiedNumbers: stripped };
}

/**
 * Matches relevant organisations strictly from the local directory based on
 * the user's question, the assistant's reply, and urgent safety detection.
 * Returns verified organisations first and caps recommendations to keep the
 * mobile UI calm and uncluttered.
 */
export function selectGroundedOrganisationIds(
  userMessage: string,
  replyText: string,
  centres: readonly HelpCentre[] = HELP_CENTRES,
  now: Date = new Date(),
): readonly string[] {
  const combined = `${userMessage}\n${replyText}`;
  const urgent = detectUrgentSafetyNeed(userMessage);
  const byId = new Map(centres.map((centre) => [centre.id, centre]));
  const matched = new Set<string>();

  if (urgent) {
    if (byId.has('musasa')) {
      matched.add('musasa');
    }
    if (/\b(rape|sexual|assault|bleeding|medical|72 hours|pep|chibharo|chipatara)\b/i.test(userMessage)) {
      if (byId.has('adult-rape-clinic')) {
        matched.add('adult-rape-clinic');
      }
    }
    if (/\b(child|children|minor|teen|under 18|mwana|vana)\b/i.test(userMessage)) {
      if (byId.has('childline')) {
        matched.add('childline');
      }
    }
  }

  for (const hint of TOPIC_ORG_HINTS) {
    if (byId.has(hint.id) && hint.pattern.test(combined)) {
      matched.add(hint.id);
    }
  }

  // Also check explicit organisation name mentions directly from the directory.
  const lowerCombined = combined.toLowerCase();
  for (const centre of centres) {
    if (lowerCombined.includes(centre.name.toLowerCase())) {
      matched.add(centre.id);
    }
  }

  // If urgent or general support was asked with no specific match, offer
  // verified generalist Zimbabwe support (Musasa) when verified.
  if (matched.size === 0 && /\b(help|support|organis|organiz|helpline|hotline|who can i call|rubatsiro)\b/i.test(userMessage)) {
    const musasa = byId.get('musasa');
    if (musasa && getEffectiveVerificationStatus(musasa, now) === 'verified') {
      matched.add('musasa');
    }
  }

  // Sort verified entries before pending/unverified and limit to at most 3 cards.
  return [...matched]
    .sort((a, b) => {
      const ca = byId.get(a);
      const cb = byId.get(b);
      const sa = ca && getEffectiveVerificationStatus(ca, now) === 'verified' ? 0 : 1;
      const sb = cb && getEffectiveVerificationStatus(cb, now) === 'verified' ? 0 : 1;
      return sa - sb;
    })
    .slice(0, 3);
}
