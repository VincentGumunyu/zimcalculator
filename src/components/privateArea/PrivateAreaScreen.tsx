'use client';

import { useEffect, useRef, useState } from 'react';
import type { ChangePinOutcome, VaultStore, VaultWipeResult } from '@/features/privateArea';
import { DiaryScreen } from './DiaryScreen';
import { EvidenceVaultScreen } from './EvidenceVaultScreen';
import { HelpCentresScreen } from './HelpCentresScreen';
import { SOSDashboardScreen } from './SOSDashboardScreen';
import { SupportAssistantScreen } from './SupportAssistantScreen';
import { VaultHomeScreen, type VaultView } from './VaultHomeScreen';
import { VaultSettingsScreen } from './VaultSettingsScreen';

/**
 * The unlocked private area.
 *
 * Rendered over the calculator rather than at its own URL, so unlocking leaves
 * no trace anywhere a casual look would find one: no history entry, no address
 * change, and nothing to discover by pressing Back. Reloading the page returns
 * to the calculator, because the area is only ever opened by the gesture.
 *
 * The area itself is a small stack of screens with no route between them, and
 * the lock state lives in one place: whichever screen is showing, Escape closes
 * the whole thing.
 */

export interface PrivateAreaScreenProps {
  readonly vault: VaultStore | null;
  readonly onLock: () => void;
  readonly onChangePin: (currentPin: string, nextPin: string) => Promise<ChangePinOutcome>;
  readonly onForget: () => void;
  readonly onWipeAllData: () => Promise<VaultWipeResult>;
  /** Restarts the inactivity timer when the area is used at all. */
  readonly notifyActivity: () => void;
}

const VIEW_LABELS: Record<VaultView, string> = {
  home: 'Private area',
  emergency: 'Emergency SOS',
  assistant: 'Support Guide (AI)',
  evidence: 'Secret Evidence Vault',
  diary: 'My Diary',
  help: 'Help Centres',
  settings: 'Vault settings',
};

const NAV_ITEMS: ReadonlyArray<{ readonly view: Exclude<VaultView, 'home'>; readonly label: string }> = [
  { view: 'emergency', label: 'SOS' },
  { view: 'assistant', label: 'Guide' },
  { view: 'evidence', label: 'Files' },
  { view: 'diary', label: 'Diary' },
  { view: 'help', label: 'Help' },
  { view: 'settings', label: 'Settings' },
];

export function PrivateAreaScreen({
  vault,
  onLock,
  onChangePin,
  onForget,
  onWipeAllData,
  notifyActivity,
}: PrivateAreaScreenProps) {
  const [view, setView] = useState<VaultView>('home');
  const panelRef = useRef<HTMLDivElement | null>(null);

  // Focus moves into the area when it opens, so a keyboard or switch user lands
  // on the surface they just unlocked instead of behind it.
  useEffect(() => {
    panelRef.current?.focus();
  }, []);

  /*
    Any use of the open area restarts the inactivity timer. Without this, sitting
    on the emergency screen reading what to do would count as being idle and the
    vault would close in the middle of an emergency.
  */
  useEffect(() => {
    const node = panelRef.current;
    if (node === null) {
      return;
    }
    const handleActivity = (): void => notifyActivity();
    node.addEventListener('pointerdown', handleActivity);
    node.addEventListener('keydown', handleActivity);
    return () => {
      node.removeEventListener('pointerdown', handleActivity);
      node.removeEventListener('keydown', handleActivity);
    };
  }, [notifyActivity]);

  // Escape closes the area from anywhere inside it. This is the fastest way out
  // if someone walks in, so it must not depend on which screen is showing.
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        event.preventDefault();
        onLock();
      }
    }
    document.addEventListener('keydown', handleKeyDown, true);
    return () => document.removeEventListener('keydown', handleKeyDown, true);
  }, [onLock]);

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="true"
      aria-label={VIEW_LABELS[view]}
      tabIndex={-1}
      data-testid="private-area"
      className="fixed inset-0 z-50 overflow-y-auto bg-app-base outline-none"
    >
      {view === 'home' ? (
        <VaultHomeScreen onLock={onLock} onNavigate={setView} />
      ) : null}

      {view === 'emergency' ? (
        <SOSDashboardScreen
          vault={vault}
          onLock={onLock}
          onBack={() => setView('home')}
        />
      ) : null}

      {view === 'assistant' ? (
        <SupportAssistantScreen
          onLock={onLock}
          onBack={() => setView('home')}
          onOpenHelpCentres={() => setView('help')}
        />
      ) : null}

      {view === 'evidence' ? (
        <EvidenceVaultScreen vault={vault} onBack={() => setView('home')} onLock={onLock} />
      ) : null}

      {view === 'diary' ? (
        <DiaryScreen vault={vault} onBack={() => setView('home')} onLock={onLock} />
      ) : null}

      {view === 'help' ? (
        <HelpCentresScreen onBack={() => setView('home')} onLock={onLock} />
      ) : null}

      {view === 'settings' ? (
        <VaultSettingsScreen
          onChangePin={onChangePin}
          onForget={onForget}
          onWipeAllData={onWipeAllData}
          onLock={onLock}
          onBack={() => setView('home')}
          onNavigate={setView}
        />
      ) : null}

      <nav
        aria-label="Private area navigation"
        data-testid="private-area-nav"
        className="pb-safe sticky bottom-0 z-30 border-t border-app-border bg-app-surface/95 px-2 py-1.5 backdrop-blur"
      >
        <div className="mx-auto grid max-w-md grid-cols-6 gap-1 md:max-w-3xl">
          {NAV_ITEMS.map((item) => {
            const active = view === item.view;
            return (
              <button
                key={item.view}
                type="button"
                onClick={() => setView(item.view)}
                aria-current={active ? 'page' : undefined}
                data-testid={`vault-nav-${item.view}`}
                className={
                  active
                    ? 'flex min-h-11 items-center justify-center rounded-2xl bg-app-primary px-1 text-[11px] font-semibold text-app-primary-on shadow-app-card sm:px-2 sm:text-xs'
                    : 'flex min-h-11 items-center justify-center rounded-2xl px-1 text-[11px] font-medium text-app-secondary transition-colors hover:bg-app-surface-muted hover:text-app-text sm:px-2 sm:text-xs'
                }
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

