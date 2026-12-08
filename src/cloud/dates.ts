/**
 * Things stores a day ("When", deadline) as UTC midnight of that calendar day, whatever the
 * device's zone. "Today" is the user's today, so it comes from the local clock of this process —
 * in a container that is `TZ`, which has to match the zone the Things apps run in.
 */
const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

export function dayStamp(y: number, month: number, d: number): number {
  return Date.UTC(y, month - 1, d) / 1000;
}

export function today(now: Date = new Date()): number {
  return dayStamp(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

export function addDays(stamp: number, days: number): number {
  return stamp + days * 86_400;
}

/** `YYYY-MM-DD` → day stamp, or null for anything that is not a real calendar day. */
export function parseDay(value: string): number | null {
  const m = ISO_DAY.exec(value);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const stamp = dayStamp(y, mo, d);
  const back = new Date(stamp * 1000);
  if (back.getUTCMonth() + 1 !== mo || back.getUTCDate() !== d) return null;
  return stamp;
}

export function formatDay(stamp: number | null): string {
  if (stamp === null || stamp <= 0) return '';
  return new Date(Math.floor(stamp) * 1000).toISOString().slice(0, 10);
}

const pad = (n: number) => String(n).padStart(2, '0');

/** An instant (creation, completion) as `YYYY-MM-DD HH:MM` local time — what AppleScript prints. */
export function formatInstant(seconds: number | null): string {
  if (seconds === null || seconds <= 0) return '';
  const d = new Date(seconds * 1000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** The scheduling fields of a todo: `st`, `sr`, `tir`, `sb`, `ato`. */
export type Schedule = {
  st: number;
  sr: number | null;
  tir: number | null;
  sb: number;
  ato: number | null;
};

const WHEN_REMINDER = /^(\d{4}-\d{2}-\d{2}|today|tomorrow)@([01]\d|2[0-3]):([0-5]\d)$/;

/** The same `when` values the AppleScript backend accepts, as cloud fields. */
export function parseWhen(when: string, now: Date = new Date()): Schedule {
  const t = today(now);
  const day = (stamp: number, ato: number | null = null): Schedule =>
    stamp <= t
      ? { st: 1, sr: stamp, tir: stamp, sb: 0, ato }
      : { st: 2, sr: stamp, tir: stamp, sb: 0, ato };

  const reminder = WHEN_REMINDER.exec(when);
  if (reminder) {
    const [, dayPart, hh, mm] = reminder;
    const stamp =
      dayPart === 'today'
        ? t
        : dayPart === 'tomorrow'
          ? addDays(t, 1)
          : parseDay(dayPart as string);
    if (stamp === null) throw new Error(`Invalid when: "${when}" is not a calendar day`);
    return day(stamp, Number(hh) * 3600 + Number(mm) * 60);
  }

  switch (when) {
    case 'today':
      return day(t);
    case 'tomorrow':
      return day(addDays(t, 1));
    case 'evening':
      return { st: 1, sr: t, tir: t, sb: 1, ato: null };
    case 'anytime':
    case 'none':
      return { st: 1, sr: null, tir: null, sb: 0, ato: null };
    case 'someday':
      return { st: 2, sr: null, tir: null, sb: 0, ato: null };
    case 'inbox':
      return { st: 0, sr: null, tir: null, sb: 0, ato: null };
  }

  const stamp = parseDay(when);
  if (stamp === null) {
    throw new Error(
      `Invalid when: "${when}". Use YYYY-MM-DD, YYYY-MM-DD@HH:MM for a reminder, ` +
        'or one of: today, tomorrow, evening, anytime, someday, none',
    );
  }
  return day(stamp);
}

/** A deadline argument: `YYYY-MM-DD`, or `none` to clear it. */
export function parseDeadline(value: string): number | null {
  if (value === 'none') return null;
  const stamp = parseDay(value);
  if (stamp === null) throw new Error(`Invalid date: "${value}" — use YYYY-MM-DD`);
  return stamp;
}
