'use client';

import type { ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ShieldAlertIcon } from '@/components/ui/icons';
import { VaultPanel } from './VaultPanel';

/**
 * The unlocked vault.
 *
 * A menu rather than a settings page: what a user needs when the area opens is
 * the thing they came for, not the configuration of the lock. The lock controls
 * are still one tap away, and "Lock now" stays in the header so closing the
 * vault never requires navigating anywhere.
 *
 * The status line is the only place the application admits, on screen, that a
 * code was accepted — and this screen only exists once it has been.
 *
 * Every card is a destination. The area owns the screen that opens, so the
 * choice is carried as a view name rather than a URL: this is a menu inside an
 * area that must leave no address, no history entry, and nothing for a Back
 * press to reveal.
 */

export type VaultView =
  | 'home'
  | 'emergency'
  | 'assistant'
  | 'evidence'
  | 'diary'
  | 'help'
  | 'settings';

export interface VaultHomeScreenProps {
  readonly onLock: () => void;
  /** Opens the screen for the destination the user chose. */
  readonly onNavigate: (view: VaultView) => void;
}

/** One tap target carrying a destination's name and its promise. */
function MenuCard({
  view,
  title,
  description,
  onNavigate,
  tone,
  children,
  testId,
}: {
  readonly view: VaultView;
  readonly title: string;
  readonly description: string;
  readonly onNavigate: (view: VaultView) => void;
  readonly tone: string;
  readonly children: ReactNode;
  readonly testId: string;
}) {
  return (
    <Card>
      <button
        type="button"
        onClick={() => onNavigate(view)}
        data-testid={testId}
        className={`flex min-h-16 w-full items-center gap-3 rounded-2xl p-3 text-left transition-opacity hover:opacity-90 ${tone}`}
      >
        {/* A tile lifted off the tint, so the glyph reads as its own layer. */}
        <span
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-app-surface shadow-app-card"
          aria-hidden="true"
        >
          {children}
        </span>
        <span className="min-w-0">
          <span className="block font-semibold text-app-text">{title}</span>
          <span className="block text-sm text-app-secondary">{description}</span>
        </span>
      </button>
    </Card>
  );
}

/** Decorative glyphs, written out here because each card names its own. */
const diaryIcon = (
  <svg
    className="h-6 w-6"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
    <line x1="16" y1="3" x2="16" y2="21" />
    <line x1="8" y1="21" x2="16" y2="21" />
  </svg>
);

const helpIcon = (
  <svg
    className="h-6 w-6"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <circle cx="12" cy="12" r="10" />
    <line x1="12" y1="1" x2="12" y2="3" />
    <line x1="12" y1="21" x2="12" y2="23" />
    <line x1="4.93" y1="4.93" x2="19.66" y2="19.66" />
    <line x1="19.66" y1="4.93" x2="4.93" y2="19.66" />
  </svg>
);

const guideIcon = (
  <svg
    className="h-6 w-6"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
  </svg>
);

export function VaultHomeScreen({ onLock, onNavigate }: VaultHomeScreenProps) {
  return (
    <VaultPanel>
      <header className="pt-safe sticky top-0 z-20 flex items-center justify-between gap-2 rounded-3xl bg-app-primary px-4 pb-3 text-app-primary-on shadow-app-header">
        <div className="flex items-center gap-2">
          <ShieldAlertIcon className="h-6 w-6" />
          <h2 className="text-lg font-semibold text-app-primary-on">Private area</h2>
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="onPrimary"
            onClick={() => onNavigate('settings')}
            data-testid="vault-open-settings"
          >
            Settings
          </Button>
          <Button
            variant="onPrimary"
            onClick={() => onLock()}
            aria-label="Lock vault and return to calculator"
            data-testid="private-area-lock"
          >
            Lock now
          </Button>
        </div>
      </header>

      <p className="rounded-2xl bg-app-primary-soft px-4 py-2 text-center text-sm font-medium text-app-primary">
        PIN verified · Vault unlocked
      </p>

      <MenuCard
        view="emergency"
        title="SOS & Trusted Contacts"
        description="Prepare alerts & manage trusted contacts"
        onNavigate={onNavigate}
        tone="bg-app-danger-soft text-app-danger"
        testId="vault-open-emergency"
      >
        <ShieldAlertIcon className="h-6 w-6" />
      </MenuCard>

      <MenuCard
        view="evidence"
        title="Secret Evidence Vault"
        description="Photos, videos, documents · Encrypted"
        onNavigate={onNavigate}
        tone="bg-app-primary-soft text-app-primary"
        testId="vault-open-evidence"
      >
        <ShieldAlertIcon className="h-6 w-6" />
      </MenuCard>

      <MenuCard
        view="diary"
        title="My Diary"
        description="Secure notes & timestamps"
        onNavigate={onNavigate}
        tone="bg-app-accent-soft text-app-accent-strong"
        testId="vault-open-diary"
      >
        {diaryIcon}
      </MenuCard>

      <MenuCard
        view="help"
        title="Help Centres"
        description="Verified Zimbabwe support services"
        onNavigate={onNavigate}
        tone="bg-app-accent-soft text-app-accent-strong"
        testId="vault-open-help"
      >
        {helpIcon}
      </MenuCard>

      <MenuCard
        view="assistant"
        title="Support Guide (AI)"
        description="Optional AI information & directory guide"
        onNavigate={onNavigate}
        tone="bg-app-primary-soft text-app-primary"
        testId="vault-open-assistant"
      >
        {guideIcon}
      </MenuCard>

      <p className="px-1 text-center text-xs text-app-secondary">
        All data stored locally · Encrypted
      </p>
    </VaultPanel>
  );
}
