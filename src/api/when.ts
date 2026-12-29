import { buildDateVar, execute, quoteString, tellThings } from '../utils/applescript.js';
import { requireUrlToken, resolveId, thingsUpdate } from './url-scheme.js';

/**
 * Things3 has two independent dates and they mean different things:
 *   "When"     — the day a todo shows up in your lists (`schedule ... for`)
 *   "Deadline" — the day it is due, shown in red (`due date`)
 * Setting a deadline when the user asked for "on Saturday" is wrong, so `when`
 * is its own parameter everywhere `due_date` is accepted.
 */
export const WHEN_ALIASES = ['today', 'tomorrow', 'evening', 'anytime', 'someday'] as const;
export type WhenAlias = (typeof WHEN_ALIASES)[number];

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
/** `2026-09-12@11:00` or `today@14:00` — the time part is what makes Things push a notification. */
const WITH_REMINDER = /^(\d{4}-\d{2}-\d{2}|today|tomorrow)@([01]\d|2[0-3]):([0-5]\d)$/;

export function isWhenAlias(value: string): value is WhenAlias {
  return (WHEN_ALIASES as readonly string[]).includes(value);
}

export function hasReminder(value: string): boolean {
  return WITH_REMINDER.test(value);
}

/** Things' URL scheme — the only interface that accepts a reminder time. */
async function urlSchemeWhen(ref: string, todoId: string | undefined, when: string): Promise<void> {
  const urlToken = requireUrlToken(`a reminder time (${when})`, 'Without it, use a plain date.');
  const id = await resolveId(ref, todoId);
  await thingsUpdate(urlToken, id, { when });
}

/**
 * Evening is the one value AppleScript cannot express: Things3 exposes it only
 * through its URL scheme, which needs the token from Things → Settings → General.
 */
async function scheduleEvening(ref: string, todoId: string | undefined): Promise<void> {
  const urlToken = requireUrlToken('evening');
  const id = await resolveId(ref, todoId);
  await execute(tellThings(`move ${ref} to list "Today"`));
  await thingsUpdate(urlToken, id, { when: 'evening' });
}

/**
 * Sets the "When" of an existing todo. `none` clears it, which in Things3 means
 * the todo falls back to Anytime.
 */
export async function applyWhen(ref: string, todoId: string | undefined, when: string) {
  // A time turns "When" into a reminder — Things only pushes a notification for those.
  if (hasReminder(when)) return urlSchemeWhen(ref, todoId, when);

  if (when === 'evening') return scheduleEvening(ref, todoId);

  if (when === 'none' || when === 'anytime') {
    await execute(tellThings(`move ${ref} to list "Anytime"`));
    return;
  }

  if (when === 'someday') {
    await execute(tellThings(`move ${ref} to list "Someday"`));
    return;
  }

  if (when === 'today') {
    await execute(tellThings(`schedule ${ref} for (current date)`));
    return;
  }

  if (when === 'tomorrow') {
    await execute(tellThings(`schedule ${ref} for ((current date) + 1 * days)`));
    return;
  }

  if (!ISO_DATE.test(when)) {
    throw new Error(
      `Invalid when: ${quoteString(when)}. Use YYYY-MM-DD, YYYY-MM-DD@HH:MM for a reminder, ` +
        `or one of: ${WHEN_ALIASES.join(', ')}, none`,
    );
  }

  await execute(tellThings(`${buildDateVar(when, 'whenD')}\nschedule ${ref} for whenD`));
}

/**
 * AppleScript handlers cannot live inside a `tell` block, so this one is prepended to
 * the script. Dates come out as YYYY-MM-DD (plus HH:MM), never the locale's date string.
 */
export const FORMAT_DATE_HANDLER = `on fmtDate(d, withTime)
  if d is missing value then return ""
  set y to year of d as string
  set m to month of d as integer
  if m < 10 then set m to "0" & m
  set dd to day of d
  if dd < 10 then set dd to "0" & dd
  set out to y & "-" & m & "-" & dd
  if withTime then
    set hh to (time of d) div 3600
    if hh < 10 then set hh to "0" & hh
    set mm to ((time of d) mod 3600) div 60
    if mm < 10 then set mm to "0" & mm
    set out to out & " " & hh & ":" & mm
  end if
  return out
end fmtDate`;

/**
 * Bulk "When" of every todo of `listRef` into `allWhens`, for scripts that carry the handler
 * above. In a `try`, like areas and projects: a list that refuses it still has to be listed.
 */
export const fetchWhens = (listRef: string) => `set allWhens to {}
try
  set allWhens to activation date of ${listRef}
end try`;

/** `whenStr` of item `i`; '' for an undated todo or when the bulk fetch came back short. */
export const WHEN_OF_ITEM = `set whenStr to ""
if i is less than or equal to (count of allWhens) then set whenStr to my fmtDate(item i of allWhens, false)`;

/** The same for the completion date: `allClosed`, then `closedStr` of item `i` with the time. */
export const fetchClosed = (listRef: string) => `set allClosed to {}
try
  set allClosed to completion date of ${listRef}
end try`;

export const CLOSED_OF_ITEM = `set closedStr to ""
if i is less than or equal to (count of allClosed) then set closedStr to my fmtDate(item i of allClosed, true)`;
