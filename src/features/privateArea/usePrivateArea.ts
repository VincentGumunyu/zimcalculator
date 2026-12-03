'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CalculatorKey, CalculatorState } from '@/features/calculator/model';
import { createPinEntryTracker, type PinEntryTracker } from './entry';
import { createPrivateAreaLock, type ChangePinOutcome, type PrivateAreaLockApi } from './lock';
import { createVaultStore, wipeAllVaultData, type VaultStore, type VaultWipeResult } from './vaultStore';

/**
 * Wires the private-area gesture to the lock without leaking it into the UI.
 *
 * The controller deliberately exposes no "is this code right?" state: a failed
 * attempt changes nothing that is rendered. The only observable outcome is the
 * area opening.
 */

export type PrivateAreaStatus = 'locked' | 'unlocked';

export interface PrivateAreaController {
  readonly status: PrivateAreaStatus;
  /** Feeds one key press to the gesture reader. Safe to call for every key. */
  readonly observeKey: (key: CalculatorKey, state: CalculatorState) => void;
  /**
   * Storage for everything sealed behind the lock, or `null` while it is
   * closed. Screens render nothing that needs a key when this is `null`.
   */
  readonly vault: VaultStore | null;
  /** Restarts the inactivity timer. Called for any use of an open vault. */
  readonly notifyActivity: () => void;
  /** Closes the area immediately. */
  readonly lock: () => void;
  readonly changePin: (currentPin: string, nextPin: string) => Promise<ChangePinOutcome>;
  /** Removes only the authentication code from this device. */
  readonly forget: () => void;
  /** Permanently deletes all encrypted vault records, drafts, files, and the code. */
  readonly wipeAllData: () => Promise<VaultWipeResult>;
}

export interface UsePrivateAreaOptions {
  /** Minutes of inactivity before the area closes again. `0` disables it. */
  readonly autoLockMinutes: number;
  /**
   * Called when the area opens. The caller uses this to wipe whatever is on
   * screen, so the code is not left displayed behind the area.
   */
  readonly onUnlocked?: () => void;
}

export function usePrivateArea({
  autoLockMinutes,
  onUnlocked,
}: UsePrivateAreaOptions): PrivateAreaController {
  const apiRef = useRef<PrivateAreaLockApi | null>(null);
  if (apiRef.current === null) {
    apiRef.current = createPrivateAreaLock();
  }

  const trackerRef = useRef<PinEntryTracker | null>(null);
  if (trackerRef.current === null) {
    trackerRef.current = createPinEntryTracker();
  }

  // The area starts closed. There is no "loading" state on purpose: nothing
  // extra is ever rendered, so the public screen cannot flash a hint that a
  // lock exists while storage is being read.
  const [status, setStatus] = useState<PrivateAreaStatus>('locked');
  // Updated on every key press while unlocked, which is what the inactivity
  // timer measures against.
  const [lastActivity, setLastActivity] = useState(0);
  // The vault key, held only while the area is open. Setting it to `null` is
  // both the effect and the record of locking.
  const [vaultKey, setVaultKey] = useState<CryptoKey | null>(null);

  const vault = useMemo(
    () => (vaultKey === null ? null : createVaultStore(vaultKey)),
    [vaultKey],
  );

  const onUnlockedRef = useRef(onUnlocked);
  useEffect(() => {
    onUnlockedRef.current = onUnlocked;
  }, [onUnlocked]);

  const lock = useCallback(() => {
    trackerRef.current?.reset();
    apiRef.current?.endSession();
    setVaultKey(null);
    setStatus((current) => (current === 'unlocked' ? 'locked' : current));
  }, []);

  const notifyActivity = useCallback(() => {
    setLastActivity(Date.now());
  }, []);

  // Inactivity timer. `autoLockMinutes` is the setting the user chooses inside
  // the private area; `0` means they have opted out of it.
  useEffect(() => {
    if (status !== 'unlocked' || autoLockMinutes <= 0) {
      return;
    }
    const timer = window.setTimeout(() => lock(), autoLockMinutes * 60_000);
    return () => window.clearTimeout(timer);
  }, [status, autoLockMinutes, lastActivity, lock]);

  useEffect(() => {
    if (status !== 'unlocked') {
      return;
    }

    function handleVisibilityChange(): void {
      // Whoever picks the phone up next must not find the area open.
      if (document.visibilityState === 'hidden') {
        lock();
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [status, lock]);

  const observeKey = useCallback<PrivateAreaController['observeKey']>(
    (key, state) => {
      const api = apiRef.current;
      const tracker = trackerRef.current;
      if (api === null || tracker === null) {
        return;
      }

      const at = Date.now();
      setLastActivity(at);

      if (status === 'unlocked') {
        // Already open: key presses are ordinary calculator input again.
        tracker.reset();
        return;
      }

      const decision = tracker.press(key, state, at);
      if (decision.kind === 'ignore') {
        return;
      }

      if (api.isEnrolled()) {
        void api.unlock(decision.pin).then((outcome) => {
          if (outcome !== 'unlocked') {
            // Nothing happens at all, on purpose: the calculator has already
            // shown the typed number as an ordinary calculation, and any
            // message here would announce that a lock exists.
            return;
          }
          tracker.reset();
          setStatus('unlocked');
          setVaultKey(api.getVaultKey());
          setLastActivity(Date.now());
          onUnlockedRef.current?.();
        });
        return;
      }

      // Nothing enrolled yet, so a single entry stays invisible. Only the
      // second deliberate entry of the same code creates the area. A device
      // that refuses storage simply never opens it: explaining why would break
      // the one guarantee this gesture exists to provide.
      if (!decision.confirmsPrevious) {
        return;
      }

      void api.enroll(decision.pin).then((outcome) => {
        if (outcome !== 'enrolled') {
          return;
        }
        tracker.reset();
        setStatus('unlocked');
        setVaultKey(api.getVaultKey());
        setLastActivity(Date.now());
        onUnlockedRef.current?.();
      });
    },
    [status],
  );

  const changePin = useCallback<PrivateAreaController['changePin']>(async (currentPin, nextPin) => {
    const api = apiRef.current;
    if (api === null) {
      return 'unavailable';
    }
    return api.changePin(currentPin, nextPin);
  }, []);

  const forget = useCallback(() => {
    apiRef.current?.forget();
    trackerRef.current?.reset();
    setVaultKey(null);
    setStatus('locked');
  }, []);

  const wipeAllData = useCallback<PrivateAreaController['wipeAllData']>(async () => {
    const result = await wipeAllVaultData({
      clearLockCache: () => {
        apiRef.current?.forget();
      },
    });
    // Drop cached vault records even on partial failure so any subsequent view
    // reflects what actually remains on disk.
    vault?.invalidateCache();
    if (result.ok) {
      trackerRef.current?.reset();
      setVaultKey(null);
      setStatus('locked');
    }
    return result;
  }, [vault]);

  return { status, observeKey, vault, notifyActivity, lock, changePin, forget, wipeAllData };
}
