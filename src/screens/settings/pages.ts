import { Archive, Bot, Cpu, FolderLock, HardDrive, Keyboard, Palette, UserRound, Users, type LucideIcon } from 'lucide-react';

/** The pages of Settings, in the order of the menu. `gap` starts a new part of the menu. */
export const PAGES = [
  { id: 'profile', name: 'Profile', icon: UserRound, text: 'Your name and picture are on your messages and in the audit log.' },
  { id: 'appearance', name: 'Appearance', icon: Palette, text: 'How Orchestrator looks on this computer. Changes apply straight away.' },
  { id: 'shortcuts', name: 'Shortcuts', icon: Keyboard, text: 'Keys that save you a click.' },
  { id: 'models', name: 'Models', icon: Cpu, gap: true, text: 'A model is the part that reads and writes for you. All of them run on this computer.' },
  { id: 'work', name: 'How agents work', icon: Bot, text: 'How much agents do at once, how long their answers are, and what they may suggest.' },
  { id: 'access', name: 'Access', icon: FolderLock, text: 'What agents can open and run. They never get further than this.' },
  { id: 'people', name: 'People and roles', icon: Users, gap: true, text: 'Supervisors and administrators can approve agents, but never their own work.' },
  { id: 'files', name: 'Files and storage', icon: HardDrive, text: 'What is kept on this computer, and for how long.' },
  { id: 'backup', name: 'Backup and transfer', icon: Archive, text: 'Keep a copy of everything, or set up another computer.' },
] as const satisfies readonly { id: string; name: string; icon: LucideIcon; text: string; gap?: boolean }[];
export type PageId = (typeof PAGES)[number]['id'];

/** Every setting by name, for the search and for links from other screens. `at` is the group that holds it. */
const FIND: { name: string; page: PageId; at: string; words?: string; admin?: boolean }[] = [
  { name: 'Display name', page: 'profile', at: 'profile', words: 'rename me' },
  { name: 'Picture', page: 'profile', at: 'profile', words: 'face avatar photo initials' },
  { name: 'Theme', page: 'appearance', at: 'appearance', words: 'dark light colour color mode' },
  { name: 'Reduce motion', page: 'appearance', at: 'effects', words: 'animation fades' },
  { name: 'Reduce transparency', page: 'appearance', at: 'effects', words: 'glass solid blur' },
  { name: 'Full screen', page: 'appearance', at: 'window', words: 'F11 window' },
  { name: 'Quick entry', page: 'shortcuts', at: 'quick-entry', words: 'keys shortcut hotkey' },
  { name: 'Other keys', page: 'shortcuts', at: 'keys', words: 'shortcut hotkey sidebar' },
  { name: 'Models on this computer', page: 'models', at: 'models', words: 'add file install' },
  { name: 'Technical names', page: 'models', at: 'models', words: 'advanced' },
  { name: 'Backup model', page: 'models', at: 'model-fallback', words: 'fallback takes over fail' },
  { name: 'Check this computer', page: 'models', at: 'check', words: 'health test memory disk engine system works' },
  { name: 'Agents at the same time', page: 'work', at: 'limits', words: 'agent limit maximum parallel' },
  { name: 'Length of an answer', page: 'work', at: 'limits', words: 'output limit words short' },
  { name: 'Keep this computer awake', page: 'work', at: 'power', words: 'sleep battery power' },
  { name: 'Suggestions', page: 'work', at: 'suggestions', words: 'better instructions improve' },
  { name: 'Folder access', page: 'access', at: 'folder-access', words: 'permissions apps confidential sensitivity' },
  { name: 'Allowed programs', page: 'access', at: 'allowed-programs', words: 'run list permissions', admin: true },
  { name: 'People and roles', page: 'people', at: 'people-and-roles', words: 'add person user administrator supervisor' },
  { name: 'Save files from Chat', page: 'files', at: 'documents', words: 'attach' },
  { name: 'Keep removed documents', page: 'files', at: 'documents', words: 'days deleted' },
  { name: 'Recycle folder', page: 'files', at: 'storage', words: 'empty delete trash' },
  { name: 'Undo history', page: 'files', at: 'storage' },
  { name: 'Make a backup', page: 'backup', at: 'backup', words: 'copy save transfer move' },
  { name: 'Restore a backup', page: 'backup', at: 'backup', words: 'transfer move computer' },
  { name: 'Import or export the configuration', page: 'backup', at: 'configuration', words: 'config file settings' },
];
export const pageOf = (group: string): PageId | undefined => FIND.find((f) => f.at === group)?.page;

/** Settings that hold every word that was typed, those with the words in their name first. */
export function findSettings(text: string, admin: boolean) {
  const typed = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (!typed.length) return [];
  const has = (where: string) => typed.every((w) => where.toLowerCase().includes(w));
  return FIND
    .filter((f) => (admin || !f.admin) && has(`${f.name} ${f.words ?? ''} ${PAGES.find((p) => p.id === f.page)!.name}`))
    .sort((a, b) => Number(has(b.name)) - Number(has(a.name)));
}
