import type { When } from './types';

export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "Every day at 07:30", "Weekdays at 07:30", "Every Monday at 09:00", "Every 4 hours" or "On the schedule 0 9 1 * *". */
export function formatSchedule(when: When): string {
  switch (when.kind) {
    case 'day': return `Every day at ${when.time}`;
    case 'weekday': return `Weekdays at ${when.time}`;
    case 'week': return `Every ${DAYS[when.day]} at ${when.time}`;
    case 'hours': return when.every === 1 ? 'Every hour' : `Every ${when.every} hours`;
    case 'custom': return `On the schedule ${when.expr}`;
  }
}

// Advanced schedules ------------------------------------------------------------

const NAMED_DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const NAMED_MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const FIELDS: { name: string; min: number; max: number; words?: string[] }[] = [
  { name: 'The minute', min: 0, max: 59 },
  { name: 'The hour', min: 0, max: 23 },
  { name: 'The day of the month', min: 1, max: 31 },
  { name: 'The month', min: 1, max: 12, words: NAMED_MONTHS },
  { name: 'The day of the week', min: 0, max: 7, words: NAMED_DAYS },
];
interface Custom { minutes: number[]; hours: number[]; days: Set<number>; months: Set<number>; weekdays: Set<number>; anyDay: boolean; anyWeekday: boolean }

function readField(text: string, { name, min, max, words }: (typeof FIELDS)[number]): number[] {
  const found = new Set<number>();
  const number = (part: string) => {
    const word = words?.indexOf(part.toUpperCase()) ?? -1;
    const n = word >= 0 ? word + min : /^\d+$/.test(part) ? Number(part) : NaN;
    if (Number.isNaN(n)) throw new Error(`${name} can’t be “${part}”.`);
    if (n < min || n > max) throw new Error(`${name} has to be between ${min} and ${max}.`);
    return n;
  };
  for (const part of text.split(',')) {
    const [range = '', step, ...rest] = part.split('/');
    const ends = range.split('-');
    if (rest.length || ends.length > 2 || range === '') throw new Error(`${name} can’t be “${part}”.`);
    const by = step === undefined ? 1 : Number(step);
    if (!/^\d+$/.test(step ?? '1') || by < 1) throw new Error(`${name} can’t be “${part}”.`);
    const from = range === '*' ? min : number(ends[0]!);
    const to = range === '*' ? max : ends.length === 2 ? number(ends[1]!) : step === undefined ? from : max;
    if (from > to) throw new Error(`${name} has to go from low to high, so “${part}” doesn’t work.`);
    for (let n = from; n <= to; n += by) found.add(n);
  }
  return [...found].sort((a, b) => a - b);
}
/** Reads five fields. Throws an error in plain words when they make no sense. */
function readCustom(expr: string): Custom {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5 || !parts[0]) throw new Error('Use five parts with spaces between them: minute, hour, day of the month, month and day of the week.');
  const [minutes, hours, days, months, weekdays] = parts.map((p, i) => readField(p, FIELDS[i]!)) as [number[], number[], number[], number[], number[]];
  return { minutes, hours, days: new Set(days), months: new Set(months), weekdays: new Set(weekdays.map((d) => d % 7)), anyDay: parts[2]!.startsWith('*'), anyWeekday: parts[4]!.startsWith('*') };
}
/** When a day of the month and a day of the week are both given, either one is enough. */
function fallsOn({ days, months, weekdays, anyDay, anyWeekday }: Custom, d: Date): boolean {
  if (!months.has(d.getMonth() + 1)) return false;
  const [day, weekday] = [days.has(d.getDate()), weekdays.has(d.getDay())];
  return anyDay || anyWeekday ? day && weekday : day || weekday;
}

// Start times ---------------------------------------------------------------------

/** Gives every start time on the day `offset` days from `now`. "Every N hours" counts from midnight. */
function startsOn(when: When, now: Date): (offset: number) => Date[] {
  const at = (offset: number, h: number, m = 0) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, h, m);
  if (when.kind === 'hours') return (offset) => Array.from({ length: Math.ceil(24 / when.every) }, (_, i) => at(offset, i * when.every));
  if (when.kind === 'custom') {
    const custom = readCustom(when.expr);
    return (offset) => (fallsOn(custom, at(offset, 12)) ? custom.hours.flatMap((h) => custom.minutes.map((m) => at(offset, h, m))) : []);
  }
  const [h = 0, m = 0] = when.time.split(':').map(Number);
  return (offset) => {
    const start = at(offset, h, m);
    const day = start.getDay();
    if (when.kind === 'weekday' && (day === 0 || day === 6)) return [];
    if (when.kind === 'week' && day !== when.day) return [];
    return [start];
  };
}
/** 29 February can be eight years away. */
const FAR = 8 * 366;
/** The next `count` start times after `now`. Shorter, or empty, when the schedule never comes round again. */
export function nextRuns(when: When, count: number, now = new Date()): Date[] {
  const starts = startsOn(when, now);
  const found: Date[] = [];
  for (let offset = 0; offset <= FAR && found.length < count; offset++) found.push(...starts(offset).filter((d) => d > now));
  return found.slice(0, count);
}
export function nextRun(when: When, now = new Date()): Date {
  const [next] = nextRuns(when, 1, now);
  if (!next) throw new Error('This schedule never comes round.');
  return next;
}
/** The last `count` start times before `now`, newest first. */
export function previousRuns(when: When, count: number, now = new Date()): Date[] {
  const starts = startsOn(when, now);
  const found: Date[] = [];
  for (let offset = 0; offset >= -FAR && found.length < count; offset--) found.push(...starts(offset).filter((d) => d < now).reverse());
  return found.slice(0, count);
}
/** What is wrong with an advanced schedule, or its next three start times. */
export function checkSchedule(expr: string, now = new Date()): { problem: string } | { next: Date[] } {
  try {
    const next = nextRuns({ kind: 'custom', expr }, 3, now);
    return next.length ? { next } : { problem: 'No day in the calendar matches this, so it would never run.' };
  } catch (e) {
    return { problem: (e as Error).message };
  }
}
