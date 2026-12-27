import { useEffect } from 'react';
import { create } from 'zustand';
import type { KeepAwake } from '../domain/types';
import { useAutomationsRunning } from './automations';
import { useChatRunning } from './chat';

/** What the computer really does, which can differ from what was chosen. */
export const useAwake = create<{ state: 'off' | 'on' | 'refused' }>(() => ({ state: 'off' }));
export const canKeepAwake = () => 'wakeLock' in navigator;

/**
 * Asks the system not to sleep. The system drops the request whenever the window is hidden, so it is asked again
 * when the window comes back.
 */
export function useKeepAwake(choice: KeepAwake = 'never') {
  const working = useChatRunning() + useAutomationsRunning() > 0;
  const wanted = choice === 'always' || (choice === 'working' && working);
  useEffect(() => {
    if (!wanted || !canKeepAwake()) return;
    let lock: WakeLockSentinel | undefined;
    let open = true;
    const ask = async () => {
      if (document.visibilityState !== 'visible' || (lock && !lock.released)) return;
      try {
        const given = await navigator.wakeLock.request('screen');
        if (!open || (lock && !lock.released)) return void given.release();
        lock = given;
        given.addEventListener('release', () => { if (open) useAwake.setState({ state: 'off' }); });
        useAwake.setState({ state: 'on' });
      } catch {
        // For example when the battery is low.
        if (open) useAwake.setState({ state: 'refused' });
      }
    };
    void ask();
    document.addEventListener('visibilitychange', ask);
    return () => {
      open = false;
      document.removeEventListener('visibilitychange', ask);
      void lock?.release();
      useAwake.setState({ state: 'off' });
    };
  }, [wanted]);
}
