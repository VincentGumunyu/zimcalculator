/**
 * Locally bundled support directory (section 6D).
 *
 * Entries are configuration data, not UI. Shipping an entry does not assert
 * that it is staffed, reachable or currently operating: that is what
 * `verification` and `lastVerifiedAt` communicate to the user.
 */

/** How an entry's accuracy was established. Drives the UI trust badge. */
export type SupportResourceVerification =
  | 'verified'
  /** Bundled placeholder used during development. Never shown as verified. */
  | 'unverified';

export interface SupportResourceContact {
  /** `voice` and `sms` are dialable, `web` opens a browser, `email` a mail app. */
  readonly kind: 'voice' | 'sms' | 'web' | 'email';
  /** E.164 number, URL or address. Populated only for verified entries. */
  readonly value: string;
  readonly label: string;
}

export interface SupportResource {
  readonly id: string;
  readonly schemaVersion: number;
  readonly organisation: string;
  readonly description: string;
  /** Service categories, e.g. `gbv`, `shelter`, `medical`, `police`. */
  readonly services: readonly string[];
  readonly contacts: readonly SupportResourceContact[];
  /** Free text such as "Mon-Fri 08:00-16:30". Never invented. */
  readonly operatingHours: string;
  /** ISO date the entry was last checked, or `null` when never checked. */
  readonly lastVerifiedAt: string | null;
  readonly verification: SupportResourceVerification;
  /** Source of the information. Required for `verified` entries. */
  readonly source: string;
}
