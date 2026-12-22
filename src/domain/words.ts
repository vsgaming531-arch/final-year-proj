import type { Permission, Role, Schedule } from './types';

export const PERMISSIONS: Permission[] = ['look', 'change', 'run', 'system'];
export const PERMISSION_WORDS: Record<Permission, string> = {
  look: 'Look at files',
  change: 'Change files',
  run: 'Run programs',
  system: 'Change system settings',
};

/** "look at files in Reports" */
export function permissionIn(permission: Permission, folder: string): string {
  const words = PERMISSION_WORDS[permission];
  return `${words[0]!.toLowerCase()}${words.slice(1)} in ${folder}`;
}

export const canApprove = (role: Role) => role === 'Supervisor' || role === 'Administrator';
export const canAdminister = (role: Role) => role === 'Administrator';

const time = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Today", "Yesterday" or "18 Dec". */
export function formatDay(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const midnight = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((midnight(now) - midnight(d)) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}
/** "Today, 09:12" or "18 Dec, 11:05". */
export function formatWhen(iso: string, now = new Date()): string {
  return `${formatDay(iso, now)}, ${time(new Date(iso))}`;
}

/** For the middle of a sentence: "today, 09:12". */
export const whenInSentence = (iso: string) => formatWhen(iso).replace(/^(Today|Yesterday)/, (day) => day.toLowerCase());

export function formatSchedule(s: Schedule | null): string {
  return s ? `Every ${s.days} at ${s.time}` : 'Not scheduled';
}
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const firstName = (name: string) => name.split(' ')[0] ?? name;
