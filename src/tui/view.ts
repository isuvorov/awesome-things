import {
  bold,
  brightBlue,
  cyan,
  dim,
  gray,
  green,
  magenta,
  red,
  yellow,
} from '../server/logger.js';
import { findUrls } from '../server/markdown.js';
import type { TodoItem } from '../types.js';
import { isOpen, liveMark, type MarkKind, type Marks } from './marks.js';
import { clip, hyperlink, textWidth, truncate, wrap } from './text.js';

/**
 * Everything `watch` draws is computed here from plain data — no terminal, no clock, no
 * Things3 — so a frame can be asserted on in a test exactly as it would appear on screen.
 */

/** `folder`: several projects bound to one folder, shown grouped by project. */
export type SourceKind = 'project' | 'area' | 'list' | 'folder';

export interface WatchState {
  title: string;
  kind: SourceKind;
  /** Undefined until the first fetch answers. */
  todos?: TodoItem[];
  /** Last fetch failed — the todos above, if any, are from the fetch before it. */
  error?: string;
  loading: boolean;
  updatedAt?: number;
  /** 0 means refresh only on `r`. */
  intervalMs: number;
  /** Every completed todo; false leaves the ones of the last hour (`DONE_FRESH_MS`). */
  showDone: boolean;
  showNotes: boolean;
  /** First body line on screen. */
  scroll: number;
  marks: Marks;
  /** Emit OSC 8 hyperlinks — only on a terminal, never into a pipe. */
  links?: boolean;
  /** Where the header title points: the project, area or list in Things3. */
  titleUrl?: string;
  /** Why the list is empty when that is expected, e.g. a folder without a project yet. */
  notice?: string;
  /** Where `watch` runs, as shown (`~/projects/x`): a project's name need not say which folder. */
  folder?: string;
}

export interface Size {
  columns: number;
  rows: number;
}

export interface Frame {
  /** Exactly `rows` lines, none wider than `columns`. */
  lines: string[];
  bodyHeight: number;
  maxScroll: number;
  /** `state.scroll` clamped to what the body allows. */
  scroll: number;
}

/**
 * Tags an agent uses to talk to the owner through its plan. `now` is the step it works on;
 * the crown `👑` marks a todo that waits for the owner — those go to the very top of the view,
 * because "what do you need from me right now" is the question the pane exists to answer.
 * Filtering Things3 by 👑 shows the owner everything waiting for them across every agent.
 * `you` is the older spelling of the crown and still counts.
 */
export const NOW_TAG = 'now';
export const YOU_TAG = '\u{1F451}';
const YOU_TAGS = new Set([YOU_TAG, 'you']);
const SIGNAL_TAGS = new Set([NOW_TAG, ...YOU_TAGS]);

export function tagList(tags: string): string[] {
  return tags
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);
}

/** Case-insensitive, and blind to a trailing emoji variation selector. */
const tagKey = (tag: string) => tag.toLowerCase().replace(/\uFE0F/g, '');

export const hasTag = (todo: TodoItem, tag: string) =>
  tagList(todo.tags).some((t) => tagKey(t) === tagKey(tag));

/** Tagged 👑, whatever its status or day. Wins over `now` when a todo carries both. */
const isCrowned = (todo: TodoItem) => tagList(todo.tags).some((t) => YOU_TAGS.has(tagKey(t)));

/** Open and being worked on right now. */
export const isNow = (todo: TodoItem) => isOpen(todo) && !isCrowned(todo) && hasTag(todo, NOW_TAG);

/**
 * Open, but put off: its "When" is after `today` (YYYY-MM-DD). The owner said "not before
 * Wednesday", so until then a 👑 is not a question that burns — on the day it comes back by
 * itself. The agent's current step is never put off, whatever date it carries.
 */
export const isLater = (todo: TodoItem, today: string) =>
  isOpen(todo) && !isNow(todo) && (todo.when ?? '') > today;

/** Open, but put off without a day: "we will do it, not now". Comes back only by hand. */
export const isSomeday = (todo: TodoItem) => isOpen(todo) && !isNow(todo) && todo.someday === true;

/** Nothing to do about it today: neither the agent's move nor the owner's. */
export const isPutOff = (todo: TodoItem, today: string) => isLater(todo, today) || isSomeday(todo);

/** Open and in Things' Today: its "When" has come. */
export const isInToday = (todo: TodoItem, today: string) =>
  isOpen(todo) && !!todo.when && todo.when <= today;

/** In This Evening, today: one left from yesterday evening is in plain Today again. */
const isThisEvening = (todo: TodoItem, today: string) =>
  isOpen(todo) && todo.evening === true && todo.when === today;

/** Open and waiting for the owner now. */
export const isForYou = (todo: TodoItem, today: string) =>
  isOpen(todo) && isCrowned(todo) && !isPutOff(todo, today);

/** Dropped, not done. Things3 spells it with one `l`. */
const isCanceled = (todo: TodoItem) => todo.status === 'canceled';

/** Opens the todo (or project) in the Things3 app — no URL-scheme token needed for `show`. */
export function thingsUrl(id: string): string {
  return `things:///show?id=${encodeURIComponent(id)}`;
}

/** `github.com/a/b` for a web url; app links (`obsidian://…`) stay as written. */
export function urlLabel(url: string): string {
  const web = /^https?:\/\/(?:www\.)?(.*?)\/?$/i.exec(url);
  return web ? web[1]! : url;
}

/** In front of the name of a todo that is in Today, where Things3 draws its star. */
const SUN = '\u2600';

/** The same for This Evening, Things3's moon. */
const MOON = '\u263E';

/** Someday: Things3 draws that checkbox with a dashed line too. */
const DASHED = '\u25CC';

/** The owner's move. Not `!`: a line copied into Claude Code would open its shell mode. One column wide. */
const CROWN = '\u265B';

/** Columns left of a todo's name: change mark, status icon, space. Wrapped lines indent as much. */
const INDENT = 3;

type Paint = (s: string) => string;
const plain: Paint = (s) => s;

const MARK_COLOR: Record<MarkKind, Paint> = {
  new: green,
  done: green,
  reopened: cyan,
  changed: yellow,
};

interface Piece {
  text: string;
  paint: Paint;
}

const piecesWidth = (pieces: Piece[]) => pieces.reduce((w, p) => w + textWidth(p.text), 0);
const paintPieces = (pieces: Piece[]) => pieces.map((p) => p.paint(p.text)).join('');

/** YYYY-MM-DD of `now` on the local clock — the same calendar Things3 shows deadlines in. */
export function localDay(now: number): string {
  const d = new Date(now);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** How long a completed todo stays on screen by itself: long enough to notice, not a logbook. */
export const DONE_FRESH_MS = 3_600_000;

/** Completed within the last hour, newest first. An older server sends no time: not fresh. */
export function freshlyDone(done: TodoItem[], now: number): TodoItem[] {
  const at = (todo: TodoItem) => Date.parse(todo.completedAt ?? '');
  return done.filter((todo) => now - at(todo) < DONE_FRESH_MS).sort((a, b) => at(b) - at(a));
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** `Wed 2026-12-30` — a day is put off to is remembered as "Wednesday", not as a number. */
export function dayLabel(day: string): string {
  const weekday = WEEKDAYS[new Date(`${day}T12:00:00`).getDay()];
  return weekday ? `${weekday} ${day}` : day;
}

/** `#a #b` — without `now` / `you`, which the icon and the section already say. */
function hashTags(tags: string): string {
  return tagList(tags)
    .filter((tag) => !SIGNAL_TAGS.has(tagKey(tag)))
    .map((tag) => `#${tag}`)
    .join(' ');
}

function firstNoteLine(notes: string): string {
  return (
    notes
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean) ?? ''
  );
}

function dueColor(due: string, today: string, open: boolean): Paint {
  if (!open) return dim;
  if (due < today) return red;
  if (due === today) return yellow;
  return gray;
}

/**
 * The name carries the state, not only the icon: bold white waits for the owner, bold yellow is
 * the step in progress, cyan is still to do, gray is put off, dim is over. Nothing else in the
 * body is cyan text, or it reads as one more todo.
 */
function nameColor(open: boolean, forYou: boolean, current: boolean, putOff: boolean): Paint {
  if (!open) return dim;
  if (putOff) return gray;
  if (forYou) return bold;
  if (current) return (s) => bold(yellow(s));
  return cyan;
}

/** Pieces joined by two spaces: whatever fits stays, the first one that does not is truncated. */
function fitPieces(pieces: Piece[], width: number): string {
  let out = '';
  let used = 0;
  for (const piece of pieces) {
    const gap = used ? 2 : 0;
    const room = width - used - gap;
    if (room < 2) break;
    const text = truncate(piece.text, room);
    out += ' '.repeat(gap) + piece.paint(text);
    used += gap + textWidth(text);
    if (text !== piece.text) break;
  }
  return out;
}

function todoLines(
  todo: TodoItem,
  state: WatchState,
  width: number,
  now: number,
  today: string,
  // In a project every todo names that project — only lists, areas and mixed folders need it.
  showProject = state.kind !== 'project',
): string[] {
  const open = isOpen(todo);
  const mark = liveMark(state.marks, todo.id, now);
  const room = Math.max(1, width - INDENT);
  const pad = ' '.repeat(INDENT);
  const gutter = mark ? MARK_COLOR[mark.kind]('\u258D') : ' ';
  const forYou = isForYou(todo, today);
  const later = isLater(todo, today);
  const someday = isSomeday(todo);
  const putOff = later || someday;
  const current = isNow(todo);
  const icon =
    todo.status === 'completed'
      ? green('\u2713')
      : todo.status === 'canceled'
        ? gray('\u2717')
        : putOff
          ? gray(isCrowned(todo) ? CROWN : someday ? DASHED : '\u25CB')
          : forYou
            ? magenta(CROWN)
            : current
              ? yellow('\u25B6')
              : cyan('\u25CB');
  const paintName = nameColor(open, forYou, current, putOff);
  // Cmd+click on the icon or the name opens the todo in Things3.
  const toThings: Paint = state.links ? (text) => hyperlink(thingsUrl(todo.id), text) : plain;

  // The Today list itself needs no suns: every row would have one. Its evening part is news.
  const inTodayList = state.kind === 'list' && state.title === 'Today';
  const sky = isThisEvening(todo, today)
    ? { sign: MOON, paint: brightBlue }
    : isInToday(todo, today) && !inTodayList
      ? { sign: SUN, paint: yellow }
      : undefined;
  const name = todo.name || '(untitled)';
  const lines = wrap(sky ? `${sky.sign} ${name}` : name, room).map((line, i) => {
    if (i > 0) return pad + toThings(paintName(line));
    const text = sky
      ? sky.paint(sky.sign) + paintName(line.slice(sky.sign.length))
      : paintName(line);
    return `${gutter}${toThings(icon)} ${toThings(text)}`;
  });

  const meta: Piece[] = [];
  if (later) meta.push({ text: `\u25F7 ${dayLabel(todo.when!)}`, paint: plain });
  if (todo.dueDate) {
    meta.push({ text: `\u2691 ${todo.dueDate}`, paint: dueColor(todo.dueDate, today, open) });
  }
  // Links from the notes: what an agent ships — a PR, a doc, a page — one click away.
  for (const url of findUrls(todo.notes)) {
    const color = !open ? dim : putOff ? gray : brightBlue;
    meta.push({
      text: `\u2197 ${urlLabel(url)}`,
      paint: state.links ? (text) => hyperlink(url, color(text)) : color,
    });
  }
  if (todo.project && showProject) meta.push({ text: todo.project, paint: gray });
  const tags = hashTags(todo.tags);
  if (tags) meta.push({ text: tags, paint: open ? gray : dim });
  if (meta.length > 0) lines.push(pad + fitPieces(meta, room));

  // What the owner has to do is usually spelled out in the notes — always show that line.
  if ((state.showNotes || forYou) && todo.notes) {
    const note = firstNoteLine(todo.notes);
    if (note) lines.push(pad + dim(truncate(note, room)));
  }
  return lines;
}

/** `── done · 5 ──────` across the whole width. */
function rule(label: string, width: number, paint: Paint = dim, paintLabel = paint): string {
  const tail = '\u2500'.repeat(Math.max(0, width - textWidth(label) - 4));
  return `${paint('\u2500\u2500')} ${paintLabel(label)} ${paint(tail)}`;
}

/** `done · 5 · 2 canceled`: work that was dropped is not work that was done. */
function closedLabel(todos: TodoItem[], suffix: string): string {
  const canceled = todos.filter(isCanceled).length;
  const done = todos.length - canceled;
  if (done === 0) return `canceled${suffix} \u00B7 ${canceled}`;
  return `done${suffix} \u00B7 ${done}${canceled > 0 ? ` \u00B7 ${canceled} canceled` : ''}`;
}

/**
 * Every body line, unscrolled: what waits for the owner first, then the other open todos in
 * Things' own order, then what is put off to a later day, soonest first, then Someday, then the
 * closed ones under a rule.
 */
export function bodyLines(state: WatchState, width: number, now: number): string[] {
  if (!state.todos) {
    if (state.error) return wrap(`\u2717 ${state.error}`, Math.max(1, width - 1)).map(red);
    return [dim(' loading\u2026')];
  }
  const today = localDay(now);
  const open = state.todos.filter(isOpen);
  const done = state.todos.filter((todo) => !isOpen(todo));
  const forYou = open.filter((todo) => isForYou(todo, today));
  const later = open
    .filter((todo) => isLater(todo, today))
    .sort((a, b) => (a.when! < b.when! ? -1 : a.when! > b.when! ? 1 : 0));
  const someday = open.filter(isSomeday);
  const rest = open.filter((todo) => !isForYou(todo, today) && !isPutOff(todo, today));
  const lines: string[] = [];
  if (forYou.length > 0) {
    lines.push(rule(`waiting for you \u00B7 ${forYou.length}`, width, magenta));
    for (const todo of forYou) lines.push(...todoLines(todo, state, width, now, today));
    if (rest.length > 0) lines.push('');
  }
  if (state.kind === 'folder') {
    // Several works in one folder: a rule per project, its name not repeated under each todo.
    const groups = new Map<string, TodoItem[]>();
    for (const todo of rest) groups.set(todo.project, [...(groups.get(todo.project) ?? []), todo]);
    let first = true;
    for (const [project, todos] of groups) {
      if (!first) lines.push('');
      first = false;
      lines.push(rule(`${project || 'no project'} \u00B7 ${todos.length}`, width, dim, bold));
      for (const todo of todos) lines.push(...todoLines(todo, state, width, now, today, false));
    }
  } else {
    for (const todo of rest) lines.push(...todoLines(todo, state, width, now, today));
  }
  if (later.length > 0) {
    if (lines.length > 0) lines.push('');
    lines.push(rule(`later \u00B7 ${later.length}`, width));
    for (const todo of later) lines.push(...todoLines(todo, state, width, now, today));
  }
  if (someday.length > 0) {
    if (lines.length > 0) lines.push('');
    lines.push(rule(`someday \u00B7 ${someday.length}`, width));
    for (const todo of someday) lines.push(...todoLines(todo, state, width, now, today));
  }

  if (done.length === 0) {
    if (open.length === 0 && state.notice) {
      lines.push(...wrap(state.notice, Math.max(1, width - 1)).map((line) => dim(` ${line}`)));
    } else if (open.length === 0) lines.push(dim(' no todos'));
    return lines;
  }
  // Older ones go without a word: the header still counts them, `c` brings them back.
  const shown = state.showDone ? done : freshlyDone(done, now);
  if (open.length === 0 && !state.showDone) lines.push(dim(' nothing open'));
  if (shown.length === 0) return lines;
  if (lines.length > 0) lines.push('');
  lines.push(rule(closedLabel(shown, state.showDone ? '' : ' in the last hour'), width));
  for (const todo of shown) lines.push(...todoLines(todo, state, width, now, today));
  return lines;
}

/**
 * The header's numbers. `open` is what can be done today; what is put off is named instead of it
 * when nothing else is open, so a finished plan with one Someday todo does not read as work.
 * `extra` ones — the blocks below say them too — give way to the title in a narrow pane.
 */
function headerCounts(todos: TodoItem[], today: string): (Piece & { extra?: boolean })[] {
  const count = (test: (todo: TodoItem) => boolean) => todos.filter(test).length;
  const open = count((todo) => isOpen(todo) && !isPutOff(todo, today));
  const later = count((todo) => isLater(todo, today));
  const someday = count(isSomeday);
  const forYou = count((todo) => isForYou(todo, today));
  const canceled = count(isCanceled);
  const done = count((todo) => !isOpen(todo)) - canceled;
  return [
    { text: `${open} open`, paint: dim, show: open > 0 || later + someday === 0 },
    { text: `${forYou} for you`, paint: magenta, show: forYou > 0 },
    { text: `${later} later`, paint: dim, show: later > 0, extra: open > 0 },
    { text: `${someday} someday`, paint: dim, show: someday > 0, extra: open > 0 },
    { text: `${done} done`, paint: dim, show: done > 0 },
    { text: `${canceled} canceled`, paint: dim, show: canceled > 0, extra: true },
  ].filter((piece) => piece.show);
}

const separated = (pieces: Piece[]): Piece[] =>
  pieces.map((piece, i) => (i > 0 ? { ...piece, text: ` \u00B7 ${piece.text}` } : piece));

function header(state: WatchState, width: number, now: number): string {
  const all = state.todos ? headerCounts(state.todos, localDay(now)) : [];
  let counts = separated(all);
  if (4 + textWidth(state.title) + piecesWidth(counts) > width) {
    counts = separated(all.filter((piece) => !piece.extra));
  }
  const countsWidth = piecesWidth(counts);
  const lead = `${cyan('\u25B8')} `;
  const titleRoom = width - 2 - (countsWidth ? countsWidth + 2 : 0);
  const link = state.links && state.titleUrl ? state.titleUrl : undefined;
  const paintTitle = (text: string) => (link ? hyperlink(link, bold(text)) : bold(text));
  if (titleRoom < 6) return lead + paintTitle(truncate(state.title, width - 2));
  const title = truncate(state.title, titleRoom);
  const gap = width - 2 - textWidth(title) - countsWidth;
  return `${lead}${paintTitle(title)}${' '.repeat(Math.max(0, gap))}${paintPieces(counts)}`;
}

/** The end of a path is what tells folders apart: `…/work/my-repo`, whole parts only. */
export function shortPath(path: string, max: number): string {
  if (textWidth(path) <= max) return path;
  const parts = path.split('/').filter(Boolean);
  for (let from = 1; from < parts.length; from++) {
    const tail = `\u2026/${parts.slice(from).join('/')}`;
    if (textWidth(tail) <= max) return tail;
  }
  return truncate(parts.at(-1) ?? path, max);
}

/**
 * The line under the header, with the folder in it — no row of its own. Dim when the title
 * already names that folder, bright when it does not. An area or a list belongs to no folder.
 */
function headerRule(state: WatchState, width: number): string {
  const room = width - 6;
  const ofProject = state.kind === 'project' || state.kind === 'folder';
  if (!state.folder || !ofProject || room < 6) return dim('\u2500'.repeat(width));
  const named = state.folder.split('/').at(-1) === state.title;
  return rule(shortPath(state.folder, room), width, dim, named ? dim : plain);
}

/**
 * The bottom row: keys on the right, and on the left nothing while all is well — no clock, no
 * scroll counter, no light. It speaks up only when there is nothing to look at yet, or when the
 * last fetch failed; that stays until one succeeds, so a retry does not hide it.
 */
function footer(state: WatchState, width: number) {
  const status: Piece[] = [];
  if (state.error) status.push({ text: `\u2717 ${state.error}`, paint: red });
  else if (state.updatedAt === undefined && state.loading) {
    status.push({ text: '\u27F3 loading\u2026', paint: yellow });
  } else if (state.intervalMs === 0) status.push({ text: 'manual', paint: dim });

  const statusWidth = piecesWidth(status);
  const hintSets: Piece[][] = [
    [
      { text: 'r', paint: plain },
      { text: ' refresh  ', paint: dim },
      { text: '^R', paint: plain },
      { text: ' reload  ', paint: dim },
      { text: 'c', paint: plain },
      { text: ' done  ', paint: dim },
      { text: 'n', paint: plain },
      { text: ' notes  ', paint: dim },
      { text: 'q', paint: plain },
      { text: ' quit', paint: dim },
    ],
    [
      { text: 'r', paint: plain },
      { text: ' refresh  ', paint: dim },
      { text: 'c', paint: plain },
      { text: ' done  ', paint: dim },
      { text: 'n', paint: plain },
      { text: ' notes  ', paint: dim },
      { text: 'q', paint: plain },
      { text: ' quit', paint: dim },
    ],
    [
      { text: 'r', paint: plain },
      { text: ' \u21BB  ', paint: dim },
      { text: 'q', paint: plain },
      { text: ' quit', paint: dim },
    ],
  ];
  const hints = hintSets.find((set) => statusWidth + 2 + piecesWidth(set) <= width);
  if (!hints) {
    // Too narrow for any hint: the status alone, its text cut to the width.
    return clip(paintPieces(status), width);
  }
  const gap = width - statusWidth - piecesWidth(hints);
  return paintPieces(status) + ' '.repeat(gap) + paintPieces(hints);
}

/** The whole screen: header, rule, the scrolled body, status line. */
export function renderFrame(state: WatchState, size: Size, now: number): Frame {
  const columns = Math.max(1, Math.floor(size.columns));
  const rows = Math.max(1, Math.floor(size.rows));
  const body = bodyLines(state, columns, now);
  const bodyHeight = Math.max(0, rows - 3);
  const maxScroll = Math.max(0, body.length - bodyHeight);
  const scroll = Math.min(Math.max(0, state.scroll), maxScroll);
  const visible = body.slice(scroll, scroll + bodyHeight);
  while (visible.length < bodyHeight) visible.push('');
  const status = footer(state, columns);

  let lines: string[];
  if (rows === 1) lines = [status];
  else if (rows === 2) lines = [header(state, columns, now), status];
  else lines = [header(state, columns, now), headerRule(state, columns), ...visible, status];
  return { lines: lines.map((line) => clip(line, columns)), bodyHeight, maxScroll, scroll };
}

/** One frame for a pipe: header and the full body, no status line and no height limit. */
export function renderPlain(state: WatchState, width: number, now: number): string {
  const lines = [
    header(state, width, now),
    headerRule(state, width),
    ...bodyLines(state, width, now),
  ];
  return lines.map((line) => clip(line, width)).join('\n');
}
