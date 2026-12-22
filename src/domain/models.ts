import type { ModelChoice } from './types';

/** The models a person can choose from on first run. */
export const MODELS: { id: ModelChoice; name: string; text: string; sizeGB?: number; recommended?: boolean }[] = [
  { id: 'general', name: 'General assistant', text: 'Reads scans, answers questions and writes notes', sizeGB: 4.7, recommended: true },
  { id: 'light', name: 'Light assistant', text: 'For older computers. Gives shorter answers', sizeGB: 2.1 },
  { id: 'file', name: 'Use a file I already have', text: 'From a USB drive or a shared folder, with no internet needed' },
];
