import { useEffect } from 'react';
import { create } from 'zustand';
import { usePreferences } from './ui';

/** The desktop window takes this one message. In a browser the page fills the screen by itself. */
interface DesktopWindow { invoke: (command: 'set_full_screen', o: { on: boolean }) => Promise<unknown> }
const desktop = () => (window as { __TAURI_INTERNALS__?: DesktopWindow }).__TAURI_INTERNALS__;

/** Whether the window fills the screen now. The wish for the next launch is a preference. */
export const useFullScreen = create<{ on: boolean }>(() => ({ on: false }));
const report = (on: boolean) => {
  useFullScreen.setState({ on });
  usePreferences.getState().setFullScreen(on);
};

export async function setFullScreen(on: boolean) {
  try {
    const shell = desktop();
    if (shell) await shell.invoke('set_full_screen', { on });
    else if (on) await document.documentElement.requestFullscreen();
    else if (document.fullscreenElement) await document.exitFullscreen();
    report(on);
  } catch {
    // The system said no, so the window and the switch stay as they are.
  }
}

/** F11 fills the screen or leaves it, and Esc leaves it. The desktop window also starts the way it was left. */
export function useFullScreenKeys() {
  useEffect(() => {
    if (desktop() && usePreferences.getState().fullScreen) void setFullScreen(true);
    const onKey = (e: KeyboardEvent) => {
      const { on } = useFullScreen.getState();
      if (e.key === 'F11') {
        e.preventDefault();
        if (!e.repeat) void setFullScreen(!on);
      }
      // Esc first closes what is open on the screen.
      if (e.key === 'Escape' && on && !document.querySelector('.scrim,.user-menu,.popover-panel,.tip,.set-menu input:not(:placeholder-shown)')) void setFullScreen(false);
    };
    // A browser can also leave by itself.
    const onChange = () => { if (!desktop()) report(document.fullscreenElement !== null); };
    // Listens before the screens do, so it sees a dialog that this Esc is about to close.
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('fullscreenchange', onChange);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('fullscreenchange', onChange);
    };
  }, []);
}
