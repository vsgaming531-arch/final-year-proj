import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type ThemeChoice = 'light' | 'dark' | 'system';

interface Preferences {
  theme: ThemeChoice;
  reduceMotion: boolean;
  dismissedHints: string[];
  setTheme: (theme: ThemeChoice) => void;
  setReduceMotion: (on: boolean) => void;
  dismissHint: (id: string) => void;
}
/** Kept between visits, because a dismissed hint has to stay dismissed. */
export const usePreferences = create<Preferences>()(
  persist(
    (set) => ({
      theme: 'light',
      reduceMotion: false,
      dismissedHints: [],
      setTheme: (theme) => set({ theme }),
      setReduceMotion: (reduceMotion) => set({ reduceMotion }),
      dismissHint: (id) => set((s) => ({ dismissedHints: [...s.dismissedHints, id] })),
    }),
    { name: 'orchestrator-preferences' },
  ),
);

export const usePalette = create<{ open: boolean }>(() => ({ open: false }));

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
