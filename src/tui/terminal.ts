import type { TodoItem } from '../types.js';
import { isOpen } from './marks.js';
import { truncate } from './text.js';
import { isForYou, isNow, isPutOff, localDay, YOU_TAG } from './view.js';

/**
 * What `watch` tells the terminal about itself, beyond the screen: the tab title, and — for
 * terminals that speak it — whether the plan is stuck on the owner. A tab you are not looking
 * at still says "👑 awesome-things · 1 for you: Pick a logo".
 *
 * There is no escape sequence for a tab *icon* in any terminal: Claude Code's ✳ / ◐ are
 * characters in the title, and Rex draws its own symbols from the program status below.
 */

/** XTWINOPS: save the current title (icon + window) on the terminal's stack / restore it. */
export const PUSH_TITLE = '\x1b[22;0t';
export const POP_TITLE = '\x1b[23;0t';

const APP = 'awesome-things';

/** Columns of a todo's name in the title: a tab shows less, and an endless OSC may be dropped. */
const TITLE_TODO_WIDTH = 60;

/** Rex's limits for decoded free-text values; a report over them is dropped whole. */
const STATUS_TITLE_BYTES = 192;
const STATUS_MSG_BYTES = 2048;

// biome-ignore lint/suspicious/noControlCharactersInRegex: stripping control characters
const CONTROL = /[\x00-\x1f\x7f]/g;

/** What waits for the owner today — a 👑 put off, to a day or to Someday, does not mark the tab. */
function waitingAt(todos: TodoItem[] | undefined, now: number): TodoItem[] {
  const today = localDay(now);
  return todos?.filter((todo) => isForYou(todo, today)) ?? [];
}

/** What the plan is up to, as one emoji in front of the title — the first that fits, top down. */
export const TAB_ICONS = {
  /** ▶️ the agent is on a todo tagged `now` — the sign that todo has in the view. */
  working: '\u25B6\uFE0F',
  /** 👑 something waits for the owner, and the agent is on nothing meanwhile. */
  waiting: YOU_TAG,
  /** 📋 todos are open, nobody is on them. Also while the list is not known yet. */
  idle: '\uD83D\uDCCB',
  /** ✅ nothing open today: the tab can be closed. */
  empty: '\u2705',
} as const;

/**
 * `▶️ awesome-things`, or `👑 awesome-things · 2 for you: Pick a logo` while todos wait for the
 * owner — the first one by name, the same one that is on top of the view. Work in progress leads:
 * with both, the icon is `▶️` and the todos for the owner are still named after the title.
 * `todos` is undefined while there is no list to judge by: still loading, or no project yet.
 */
export function tabTitle(title: string, todos: TodoItem[] | undefined, now: number): string {
  if (!todos) return `${TAB_ICONS.idle} ${title}`;
  const working = todos.some(isNow);
  const waiting = waitingAt(todos, now);
  if (waiting.length > 0) {
    const icon = working ? TAB_ICONS.working : TAB_ICONS.waiting;
    const first = truncate(waiting[0]!.name, TITLE_TODO_WIDTH);
    return `${icon} ${title} \u00B7 ${waiting.length} for you: ${first}`;
  }
  if (working) return `${TAB_ICONS.working} ${title}`;
  const today = localDay(now);
  const open = todos.some((todo) => isOpen(todo) && !isPutOff(todo, today));
  return `${open ? TAB_ICONS.idle : TAB_ICONS.empty} ${title}`;
}

/** OSC 0 — tab and window title at once. A control character would end it early. */
export function titleSequence(title: string): string {
  return `\x1b]0;${title.replace(CONTROL, ' ')}\x07`;
}

/** Base64 of the UTF-8 text, cut to `maxBytes` on a character boundary, never mid-character. */
export function base64Utf8(text: string, maxBytes: number): string {
  let out = '';
  let bytes = 0;
  for (const ch of text.replace(CONTROL, ' ')) {
    const size = Buffer.byteLength(ch, 'utf8');
    if (bytes + size > maxBytes) break;
    out += ch;
    bytes += size;
  }
  return Buffer.from(out, 'utf8').toString('base64');
}

/**
 * Rex Program Status Protocol, OSC 7501 (superlogical.com/rex/docs/build/program-status).
 * Todos tagged 👑 make the pane `blocked` with `kind=question` — Rex marks the tab and the
 * session picker until they are done. Nothing waiting → `clear`, and so is a plan with a todo
 * in progress: `blocked` means "cannot continue until the user does something", and it does.
 * Terminals that do not know OSC 7501 ignore it, which the protocol relies on.
 */
export function statusSequence(title: string, todos: TodoItem[] | undefined, now: number): string {
  const waiting = waitingAt(todos, now);
  if (waiting.length === 0 || todos?.some(isNow)) return '\x1b]7501;state=clear\x1b\\';
  const first = waiting[0]!.name;
  const msg = waiting.length === 1 ? first : `${first} (+${waiting.length - 1} more)`;
  return (
    `\x1b]7501;state=blocked:kind=question:app=${APP}` +
    `:title=${base64Utf8(title, STATUS_TITLE_BYTES)}` +
    `:msg=${base64Utf8(msg, STATUS_MSG_BYTES)}\x1b\\`
  );
}

/** Leaves the tab as it was: no status record, the title from before `watch`. */
export function restoreSequence(): string {
  // An empty title first: a terminal without a title stack falls back to its default
  // instead of keeping "▶️ project" after the view is gone.
  return `\x1b]7501;state=clear\x1b\\${titleSequence('')}${POP_TITLE}`;
}
