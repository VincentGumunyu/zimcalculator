'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppHeader } from '@/components/layout/AppHeader';
import { CalculatorDisplay } from '@/components/calculator/CalculatorDisplay';
import { CalculatorFunctionPad } from '@/components/calculator/CalculatorFunctionPad';
import { CalculatorKeypad } from '@/components/calculator/CalculatorKeypad';
import { CalculatorToolbar } from '@/components/calculator/CalculatorToolbar';
import { HistoryPanel } from '@/components/calculator/HistoryPanel';
import { SettingsPanel } from '@/components/calculator/SettingsPanel';
import { PrivateAreaScreen } from '@/components/privateArea/PrivateAreaScreen';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { IconButton } from '@/components/ui/Button';
import { AppearanceIcon, HistoryIcon } from '@/components/ui/icons';
import {
  applyKey,
  findRepeatOperation,
  initialCalculatorState,
  selectDisplay,
  type CalculatorKey,
  type CalculatorState,
} from '@/features/calculator/model';
import { useCalculatorKeyboard } from '@/features/calculator/hooks/useCalculatorKeyboard';
import { vibrate } from '@/features/settings/haptics';
import { useSettings } from '@/features/settings/SettingsContext';
import { readPinCandidate, usePrivateArea } from '@/features/privateArea';
import {
  createHistoryEntry,
  createHistoryRepository,
  type HistoryRepository,
} from '@/features/calculator/history';
import type { CalculatorHistoryEntry } from '@/types';

type ActivePanel = 'none' | 'history' | 'settings';

/**
 * The public calculator screen.
 *
 * State ownership: this component holds the input state and the history list and
 * delegates every decision to the pure model. It never performs arithmetic
 * itself, which is why the same behaviour can be checked in a unit test without
 * rendering anything.
 */
export function CalculatorScreen() {
  const { settings, updateSettings } = useSettings();
  const [state, setState] = useState<CalculatorState>(initialCalculatorState);
  const [history, setHistory] = useState<readonly CalculatorHistoryEntry[]>([]);
  const [historyPersistent, setHistoryPersistent] = useState(true);
  const [activePanel, setActivePanel] = useState<ActivePanel>('none');
  // The scientific pad and its "2nd" layer are view modes: they change what
  // the keys do, not what has been calculated.
  const [scientific, setScientific] = useState(false);
  const [second, setSecond] = useState(false);

  // Mirrors `state` so a key press always reads the latest value, even when
  // several presses land inside a single React batch.
  const stateRef = useRef(state);
  // Set once the user changes history, so a slow initial read cannot overwrite
  // a newer list with a stale one.
  const historyMutatedRef = useRef(false);

  const repositoryRef = useRef<HistoryRepository | null>(null);
  if (repositoryRef.current === null) {
    repositoryRef.current = createHistoryRepository();
  }

  useEffect(() => {
    const repository = repositoryRef.current;
    if (repository === null) {
      return;
    }
    setHistoryPersistent(repository.isPersistent());
    let cancelled = false;
    void repository.list().then((entries) => {
      if (!cancelled && !historyMutatedRef.current) {
        setHistory(entries);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const display = useMemo(() => selectDisplay(state), [state]);

  /**
   * Keeps the angle unit in step with the saved preference.
   *
   * The setting is read asynchronously, so it arrives after the first render;
   * the calculator adopts it as soon as it is known.
   */
  useEffect(() => {
    const angleMode = settings.angleMode;
    if (stateRef.current.angleMode === angleMode) {
      return;
    }
    const next = { ...stateRef.current, angleMode };
    stateRef.current = next;
    setState(next);
  }, [settings.angleMode]);

  /**
   * Wipes the calculation. Used when the private area opens, because the last
   * thing on screen is the code the user typed: leaving it displayed behind the
   * area, or showing it again after they lock up, would hand it to whoever
   * looks at the phone next.
   */
  const resetCalculation = useCallback(() => {
    const cleared = { ...initialCalculatorState, angleMode: stateRef.current.angleMode };
    stateRef.current = cleared;
    setState(cleared);
  }, []);

  const { status, observeKey, lock, changePin, forget, wipeAllData, vault, notifyActivity } =
    usePrivateArea({
      autoLockMinutes: settings.autoLockMinutes,
      onUnlocked: resetCalculation,
    });
  const isPrivateAreaOpen = status === 'unlocked';

  const handleKey = useCallback(
    (key: CalculatorKey) => {
      const outcome = applyKey(stateRef.current, key);
      stateRef.current = outcome.state;
      setState(outcome.state);

      // Purely cosmetic feedback: a slightly longer pulse confirms an equals.
      vibrate(settings.hapticsEnabled, key.type === 'equals' ? 20 : 10);

      // The angle unit is a preference, so it survives a reload.
      if (key.type === 'angle-mode') {
        updateSettings({ angleMode: outcome.state.angleMode });
      }

      // The private-area gesture is read from the state this key just produced.
      // Everything above stays a plain calculator: an entry that is not the
      // right code changes nothing on screen and looks exactly like the
      // calculation it appears to be.
      observeKey(key, outcome.state);

      const repository = repositoryRef.current;
      if (outcome.effects.length === 0 || repository === null) {
        return;
      }

      // A bare number of four to eight digits is never recorded. It has the
      // same shape as a code, and writing a code into plain, unencrypted
      // calculator history would defeat the lock entirely.
      if (readPinCandidate(outcome.state) !== null) {
        return;
      }

      historyMutatedRef.current = true;
      const entries = outcome.effects.map(createHistoryEntry);

      void (async () => {
        let latest: readonly CalculatorHistoryEntry[] = [];
        for (const entry of entries) {
          // `append` returns the authoritative list, so no local copy of the
          // history is needed here and this callback can stay dependency free.
          latest = await repository.append(entry);
        }
        setHistory(latest);
        setHistoryPersistent(repository.isPersistent());
      })();
    },
    [settings.hapticsEnabled, observeKey, updateSettings],
  );

  const handleClearHistory = useCallback(() => {
    historyMutatedRef.current = true;
    setHistory([]);
    void repositoryRef.current?.clear();
  }, []);

  const handleUseEntry = useCallback((entry: CalculatorHistoryEntry) => {
    // Recalling an entry restores it as a completed calculation so the user can
    // carry on from the answer.
    const recalled: CalculatorState = {
      expression: entry.expression,
      phase: 'result',
      result: entry.result,
      resultValue: entry.value,
      errorMessage: null,
      errorCode: null,
      repeat: findRepeatOperation(entry.expression),
      angleMode: stateRef.current.angleMode,
    };
    stateRef.current = recalled;
    setState(recalled);
    setActivePanel('none');
  }, []);

  // Physical keyboard input is suspended while a panel is open, so Escape closes
  // the panel instead of clearing the calculation. It is also suspended while
  // the private area is open, because the area owns the screen.
  useCalculatorKeyboard({
    onKey: handleKey,
    enabled: activePanel === 'none' && !isPrivateAreaOpen,
  });

  const historyPanel = (
    <HistoryPanel
      entries={history}
      onUseEntry={handleUseEntry}
      onClear={handleClearHistory}
      isPersistent={historyPersistent}
    />
  );

  return (
    <div className="flex min-h-dvh flex-col bg-app-base">
      <AppHeader
        actions={
          <>
            <IconButton
              variant="onPrimary"
              onClick={() => setActivePanel('history')}
              aria-label="Show history"
              data-testid="open-history"
            >
              <HistoryIcon />
            </IconButton>
            <IconButton
              variant="onPrimary"
              onClick={() => setActivePanel('settings')}
              aria-label="Show settings"
              data-testid="open-settings"
            >
              <AppearanceIcon />
            </IconButton>
          </>
        }
      />

      <main className="mx-auto flex w-full max-w-5xl flex-1 gap-6 px-3 pb-safe sm:px-4 lg:py-4">
        <section
          aria-label="Calculator"
          data-scientific={scientific ? 'true' : undefined}
          className="flex w-full flex-1 flex-col justify-end gap-3 pb-2 lg:max-w-md"
        >
          <CalculatorDisplay display={display} />

          {state.phase === 'error' && state.errorMessage !== null ? (
            <p role="alert" className="px-1 text-sm text-app-danger">
              {state.errorMessage}
            </p>
          ) : null}

          <CalculatorToolbar
            scientific={scientific}
            second={second}
            angleMode={state.angleMode}
            onToggleScientific={() => setScientific((current) => !current)}
            onToggleSecond={() => setSecond((current) => !current)}
            onToggleAngleMode={() => handleKey({ type: 'angle-mode' })}
            disabled={activePanel !== 'none'}
          />

          {scientific ? (
            <CalculatorFunctionPad second={second} onKey={handleKey} disabled={activePanel !== 'none'} />
          ) : null}

          <CalculatorKeypad onKey={handleKey} disabled={activePanel !== 'none'} />
        </section>

        {/*
          Wide screens show history beside the keypad. Narrow screens use the
          sheet instead, because a permanently visible list would squeeze the
          keypad below the comfortable tap size.
        */}
        <aside aria-label="Calculation history" className="hidden w-80 shrink-0 py-4 lg:block">
          <div className="rounded-3xl border border-app-border bg-app-surface p-4 shadow-app-card">
            <h2 className="pb-3 text-base font-semibold text-app-text">History</h2>
            <div className="max-h-[60dvh] overflow-y-auto">{historyPanel}</div>
          </div>
        </aside>
      </main>

      <BottomSheet
        open={activePanel === 'history'}
        title="History"
        onClose={() => setActivePanel('none')}
      >
        {historyPanel}
      </BottomSheet>

      <BottomSheet
        open={activePanel === 'settings'}
        title="Settings"
        onClose={() => setActivePanel('none')}
      >
        <SettingsPanel />
      </BottomSheet>

      {/*
        The area is an overlay rather than a route: unlocking changes no
        address, adds nothing to browser history, and leaves nothing for a Back
        press to reveal.
      */}
      {isPrivateAreaOpen ? (
        <PrivateAreaScreen
          vault={vault}
          onLock={lock}
          onChangePin={changePin}
          onForget={forget}
          onWipeAllData={wipeAllData}
          notifyActivity={notifyActivity}
        />
      ) : null}
    </div>
  );
}
