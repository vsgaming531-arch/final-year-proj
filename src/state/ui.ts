import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type ThemeChoice = 'light' | 'dark' | 'system';

interface Preferences {
  theme: ThemeChoice;
  reduceMotion: boolean;
  setTheme: (theme: ThemeChoice) => void;
  setReduceMotion: (on: boolean) => void;
}
/** Kept between visits. */
export const usePreferences = create<Preferences>()(
  persist(
    (set) => ({
      theme: 'light',
      reduceMotion: false,
      setTheme: (theme) => set({ theme }),
      setReduceMotion: (reduceMotion) => set({ reduceMotion }),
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
