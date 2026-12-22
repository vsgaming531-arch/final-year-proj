import type { When } from './types';

export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "Every day at 07:30", "Weekdays at 07:30", "Every Monday at 09:00" or "Every 4 hours". */
export function formatSchedule(when: When): string {
  switch (when.kind) {
    case 'day': return `Every day at ${when.time}`;
    case 'weekday': return `Weekdays at ${when.time}`;
    case 'week': return `Every ${DAYS[when.day]} at ${when.time}`;
    case 'hours': return when.every === 1 ? 'Every hour' : `Every ${when.every} hours`;
  }
}

/** Every start time on the day `offset` days from `now`. "Every N hours" counts from midnight. */
function startsOn(when: When, now: Date, offset: number): Date[] {
  const at = (h: number, m = 0) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, h, m);
  if (when.kind === 'hours') return Array.from({ length: Math.ceil(24 / when.every) }, (_, i) => at(i * when.every));
  const [h = 0, m = 0] = when.time.split(':').map(Number);
  const start = at(h, m);
  const day = start.getDay();
  if (when.kind === 'weekday' && (day === 0 || day === 6)) return [];
  if (when.kind === 'week' && day !== when.day) return [];
  return [start];
}
export function nextRun(when: When, now = new Date()): Date {
  for (let offset = 0; offset <= 8; offset++) {
    const next = startsOn(when, now, offset).find((d) => d > now);
    if (next) return next;
  }
  throw new Error('Every schedule repeats within a week');
}
/** The last `count` start times before `now`, newest first. */
export function previousRuns(when: When, count: number, now = new Date()): Date[] {
  const found: Date[] = [];
  for (let offset = 0; found.length < count; offset--) found.push(...startsOn(when, now, offset).filter((d) => d < now).reverse());
  return found.slice(0, count);
}
