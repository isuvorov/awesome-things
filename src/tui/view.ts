import { bold, cyan, dim, gray, green, red, yellow } from '../server/logger.js';
import type { TodoItem } from '../types.js';
import { isOpen, liveMark, type MarkKind, type Marks } from './marks.js';
import { clip, textWidth, truncate, wrap } from './text.js';

/**
 * Everything `watch` draws is computed here from plain data — no terminal, no clock, no
 * Things3 — so a frame can be asserted on in a test exactly as it would appear on screen.
 */

export type SourceKind = 'project' | 'area' | 'list';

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
  showDone: boolean;
  showNotes: boolean;
  /** First body line on screen. */
  scroll: number;
  marks: Marks;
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

/** `just now`, `12s ago`, `3m ago`, `2h ago`. */
export function ago(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 1) return 'just now';
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  return `${Math.floor(s / 3600)}h ago`;
}

function hashTags(tags: string): string {
  return tags
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean)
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
): string[] {
  const open = isOpen(todo);
  const mark = liveMark(state.marks, todo.id, now);
  const room = Math.max(1, width - INDENT);
  const pad = ' '.repeat(INDENT);
  const gutter = mark ? MARK_COLOR[mark.kind]('\u258D') : ' ';
  const icon =
    todo.status === 'completed'
      ? green('\u2713')
      : todo.status === 'canceled'
        ? gray('\u2717')
        : cyan('\u25CB');
  const paintName = open ? plain : dim;

  const lines = wrap(todo.name || '(untitled)', room).map(
    (line, i) => (i === 0 ? `${gutter}${icon} ` : pad) + paintName(line),
  );

  const meta: Piece[] = [];
  if (todo.dueDate) {
    meta.push({ text: `\u2691 ${todo.dueDate}`, paint: dueColor(todo.dueDate, today, open) });
  }
  // In a project every todo names that project — only lists and areas mix them.
  if (todo.project && state.kind !== 'project') meta.push({ text: todo.project, paint: gray });
  if (todo.tags) meta.push({ text: hashTags(todo.tags), paint: open ? cyan : dim });
  if (meta.length > 0) lines.push(pad + fitPieces(meta, room));

  if (state.showNotes && todo.notes) {
    const note = firstNoteLine(todo.notes);
    if (note) lines.push(pad + dim(truncate(note, room)));
  }
  return lines;
}

/** `── done · 5 ──────` across the whole width. */
function rule(label: string, width: number): string {
  const head = `\u2500\u2500 ${label} `;
  return dim(head + '\u2500'.repeat(Math.max(0, width - textWidth(head))));
}

/**
 * Every body line, unscrolled: open todos in Things' own order, then the done ones under a
 * rule (or one line saying how many are hidden).
 */
export function bodyLines(state: WatchState, width: number, now: number): string[] {
  if (!state.todos) {
    if (state.error) return wrap(`\u2717 ${state.error}`, Math.max(1, width - 1)).map(red);
    return [dim(' loading\u2026')];
  }
  const today = localDay(now);
  const open = state.todos.filter(isOpen);
  const done = state.todos.filter((todo) => !isOpen(todo));
  const lines: string[] = [];
  for (const todo of open) lines.push(...todoLines(todo, state, width, now, today));

  if (done.length === 0) {
    if (open.length === 0) lines.push(dim(' no todos'));
    return lines;
  }
  if (!state.showDone) {
    if (open.length === 0) lines.push(dim(' nothing open'));
    lines.push('', dim(` ${done.length} done hidden \u00B7 press c`));
    return lines;
  }
  if (open.length > 0) lines.push('');
  lines.push(rule(`done \u00B7 ${done.length}`, width));
  for (const todo of done) lines.push(...todoLines(todo, state, width, now, today));
  return lines;
}

function header(state: WatchState, width: number): string {
  const todos = state.todos;
  const openCount = todos ? todos.filter(isOpen).length : 0;
  const doneCount = todos ? todos.length - openCount : 0;
  const counts = !todos
    ? ''
    : doneCount > 0
      ? `${openCount} open \u00B7 ${doneCount} done`
      : `${openCount} open`;
  const lead = `${cyan('\u25B8')} `;
  const titleRoom = width - 2 - (counts ? textWidth(counts) + 2 : 0);
  if (titleRoom < 6) return lead + bold(truncate(state.title, width - 2));
  const title = truncate(state.title, titleRoom);
  const gap = width - 2 - textWidth(title) - textWidth(counts);
  return `${lead}${bold(title)}${' '.repeat(Math.max(0, gap))}${dim(counts)}`;
}

function footer(state: WatchState, width: number, now: number, above: number, below: number) {
  const status: Piece[] = [];
  if (state.loading) {
    status.push({
      text: state.updatedAt ? '\u27F3 updating\u2026' : '\u27F3 loading\u2026',
      paint: yellow,
    });
  } else if (state.error) {
    status.push({ text: `\u2717 ${state.error}`, paint: red });
  } else if (state.updatedAt !== undefined) {
    status.push(
      { text: '\u25CF', paint: green },
      { text: ` ${ago(now - state.updatedAt)}`, paint: dim },
    );
  }
  if (state.intervalMs === 0) status.push({ text: ' \u00B7 manual', paint: dim });
  if (above > 0 || below > 0) {
    const arrows = [above > 0 ? `\u2191${above}` : '', below > 0 ? `\u2193${below}` : '']
      .filter(Boolean)
      .join(' ');
    status.push({ text: ` \u00B7 ${arrows}`, paint: dim });
  }

  const statusWidth = piecesWidth(status);
  const hintSets: Piece[][] = [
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
  const below = Math.max(0, body.length - scroll - bodyHeight);
  const status = footer(
    state,
    columns,
    now,
    bodyHeight > 0 ? scroll : 0,
    bodyHeight > 0 ? below : 0,
  );

  let lines: string[];
  if (rows === 1) lines = [status];
  else if (rows === 2) lines = [header(state, columns), status];
  else lines = [header(state, columns), dim('\u2500'.repeat(columns)), ...visible, status];
  return { lines: lines.map((line) => clip(line, columns)), bodyHeight, maxScroll, scroll };
}

/** One frame for a pipe: header and the full body, no status line and no height limit. */
export function renderPlain(state: WatchState, width: number, now: number): string {
  const lines = [
    header(state, width),
    dim('\u2500'.repeat(width)),
    ...bodyLines(state, width, now),
  ];
  return lines.map((line) => clip(line, width)).join('\n');
}
