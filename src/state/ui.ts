import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type ThemeChoice = 'light' | 'dark' | 'system';

interface Preferences {
  theme: ThemeChoice;
  reduceMotion: boolean;
  reduceTransparency: boolean;
  /** Whether the window filled the screen when it was last used. */
  fullScreen: boolean;
  /** Left out until the person chooses, so the width of the window decides. */
  sidebar?: 'shown' | 'hidden';
  /** Whether Chat shows what the agent did beside the conversation. */
  activity: boolean;
  setActivity: (on: boolean) => void;
  setTheme: (theme: ThemeChoice) => void;
  setReduceMotion: (on: boolean) => void;
  setReduceTransparency: (on: boolean) => void;
  setFullScreen: (on: boolean) => void;
  setSidebar: (sidebar: 'shown' | 'hidden') => void;
}
/** Kept between visits. */
export const usePreferences = create<Preferences>()(
  persist(
    (set) => ({
      theme: 'light',
      reduceMotion: false,
      reduceTransparency: false,
      fullScreen: false,
      activity: false,
      setActivity: (activity) => set({ activity }),
      setTheme: (theme) => set({ theme }),
      setReduceMotion: (reduceMotion) => set({ reduceMotion }),
      setReduceTransparency: (reduceTransparency) => set({ reduceTransparency }),
      setFullScreen: (fullScreen) => set({ fullScreen }),
      setSidebar: (sidebar) => set({ sidebar }),
    }),
    { name: 'orchestrator-preferences' },
  ),
);

export interface Toast {
  id: number;
  text: string;
  undo?: () => void;
}
export const useToasts = create<{ toasts: Toast[] }>(() => ({ toasts: [] }));
let toastId = 0;
export const showToast = (text: string, undo?: () => void) =>
  useToasts.setState((s) => ({ toasts: [...s.toasts, { id: ++toastId, text, undo }] }));
export const hideToast = (id: number) => useToasts.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
