import type { FolderAccess, Permission, Role, Session, SessionFilter } from './types';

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

/** "Look at files, Change files" */
export const listPermissions = (can: Permission[]) => PERMISSIONS.filter((p) => can.includes(p)).map((p) => PERMISSION_WORDS[p]).join(', ');
/** Automations may never start an agent that runs programs or changes system settings. */
export const canRunAlone = (access: FolderAccess[]) => !access.some((a) => a.can.includes('run') || a.can.includes('system'));

export const canApprove = (role: Role) => role === 'Supervisor' || role === 'Administrator';
export const canAdminister = (role: Role) => role === 'Administrator';
export const canReadLogs = (role: Role) => role === 'Administrator' || role === 'Engineer';

const time = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Today", "Yesterday", "Tomorrow" or "18 Dec", with the year when it is another one. */
export function formatDay(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const midnight = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((midnight(now) - midnight(d)) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days === -1) return 'Tomorrow';
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() === now.getFullYear() ? '' : ` ${d.getFullYear()}`}`;
}
/** "Today, 09:12" or "18 Dec, 11:05". */
export function formatWhen(iso: string, now = new Date()): string {
  return `${formatDay(iso, now)}, ${time(new Date(iso))}`;
}

/** For the middle of a sentence: "today, 09:12". */
export const whenInSentence = (iso: string) => formatWhen(iso).replace(/^(Today|Yesterday|Tomorrow)/, (day) => day.toLowerCase());

/** "2026-12-22" in the time of this computer, as date fields use it. */
export const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** "09:12", or "09:12:40" with seconds. */
export const formatTime = (iso: string, seconds = false) => {
  const d = new Date(iso);
  return seconds ? `${time(d)}:${String(d.getSeconds()).padStart(2, '0')}` : time(d);
};
/** "just now", "12m ago", "2h ago" or "3d ago". */
export function formatAgo(iso: string, now = new Date()): string {
  const minutes = Math.floor((now.getTime() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)}h ago`;
  return `${Math.floor(minutes / (60 * 24))}d ago`;
}
/** "41s" or "2m 05s". */
export const formatSeconds = (s: number) => (s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`);
export const formatMB = (mb: number) => (mb === 0 ? '0 MB' : mb >= 1000 ? `${(mb / 1000).toFixed(1)} GB` : mb < 1 ? `${Math.max(1, Math.round(mb * 1000))} KB` : `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`);

/** "12,400" */
export const formatCount = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, ',');
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
/** "MK" */
export const initialsOf = (name: string) => name.split(' ').map((w) => w[0]).join('').slice(0, 2);
export const firstName = (name: string) => name.split(' ')[0] ?? name;

// Sessions --------------------------------------------------------------------

export const isCompleted = (s: Session) => s.status === 'Done' || s.status === 'Stopped';
/** Matches the tab, the agent and the name, before the three Options are applied. */
export const inSessionView = (s: Session, f: SessionFilter) =>
  (f.show === 'all' || s.archived === (f.show === 'archived')) &&
  (!f.agent || s.agent === f.agent) &&
  (!f.name || s.title.toLowerCase().includes(f.name.trim().toLowerCase()));
/** Archived sessions are finished by nature, so "completed" only hides current ones. */
export const sessionMatches = (s: Session, f: SessionFilter) =>
  inSessionView(s, f) && (f.background || !s.background) && (f.unrouted || !s.unrouted) && (f.completed || s.archived || !isCompleted(s));
