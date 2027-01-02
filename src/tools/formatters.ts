import { bold, cyan, dim, gray, green, red, yellow } from '../server/logger.js';
import type {
  ActionResult,
  GetAreaTodosResult,
  GetProjectTodosResult,
  ListAreasResult,
  ListProjectsResult,
  ListTagsResult,
  ListTodosResult,
  SearchTodosResult,
  TodoItem,
} from '../types.js';

// ── Helpers ────────────────────────────────────────────────────

function truncate(s: string, max: number): string {
  if (s.length <= max) return s;
  return `${s.slice(0, max - 1)}\u2026`;
}

/** Things3's comma-joined `tag names` → `#a #b`. */
function hashTags(tags: string): string {
  return tags
    .split(',')
    .map((tag) => `#${tag.trim()}`)
    .join(' ');
}

function firstLine(s: string, max = 80): string {
  const line = s.split('\n')[0].trim();
  return truncate(line, max);
}

type Stateful = Pick<TodoItem, 'status' | 'someday'>;

const isClosed = (t: Stateful) => t.status === 'completed' || t.status === 'canceled';

/** The same signs `watch` draws: done, dropped, Someday, to do. */
function stateIcon(t: Stateful): string {
  if (t.status === 'completed') return dim(green('\u2713'));
  if (t.status === 'canceled') return dim(gray('\u2717'));
  return t.someday ? gray('\u25CC') : cyan('\u25CB');
}

/** Markdown's checkbox, and `[-]` for what was dropped. */
function checkbox(t: Stateful): string {
  return t.status === 'completed' ? '[x]' : t.status === 'canceled' ? '[-]' : '[ ]';
}

// ── Formatter interface ────────────────────────────────────────

export interface Formatters {
  formatTodos: (r: ListTodosResult) => string;
  formatSearch: (r: SearchTodosResult) => string;
  formatProjects: (r: ListProjectsResult) => string;
  formatProjectTodos: (r: GetProjectTodosResult) => string;
  formatAreaTodos: (r: GetAreaTodosResult) => string;
  formatTags: (r: ListTagsResult) => string;
  formatAreas: (r: ListAreasResult) => string;
  formatAction: (r: ActionResult) => string;
}

/** A batch that half worked must say so — the summary line alone hides which ids failed. */
function failedLines(result: ActionResult, mark: string): string[] {
  return (result.results ?? [])
    .filter((item) => !item.ok)
    .map((item) => `${mark}${item.id}: ${item.message}`);
}

export type FormatStyle = 'pretty' | 'table' | 'plain';

// ── Pretty formatters ──────────────────────────────────────────

function prettyTodoLine(t: TodoItem): string {
  const isOpen = !isClosed(t);
  const icon = stateIcon(t);
  const name = isOpen && !t.someday ? bold(t.name) : dim(t.name);
  const nameParts = [name];
  if (t.project) nameParts.push(gray(`[${t.project}]`));
  const lines = [`  ${icon}  ${nameParts.join('  ')}`];

  const meta: string[] = [];
  if (t.dueDate) meta.push(yellow(`\uD83D\uDCC5 ${t.dueDate}`));
  if (t.tags)
    meta.push(
      cyan(
        t.tags
          .split(',')
          .map((tag) => `#${tag.trim()}`)
          .join(' '),
      ),
    );

  const noteLine = t.notes ? firstLine(t.notes) : '';
  if (noteLine || meta.length) {
    const parts: string[] = [];
    if (noteLine) parts.push(dim(noteLine));
    if (meta.length) parts.push(meta.join('  '));
    lines.push(`     ${parts.join('  ')}`);
  }

  return isOpen ? lines.join('\n') : dim(lines.join('\n'));
}

const prettyFormatters: Formatters = {
  formatTodos(result) {
    const header = `  ${bold(result.list)} ${dim(`(${result.todos.length} todos)`)}`;
    if (result.todos.length === 0) return `${header}\n\n  ${dim('(none)')}`;
    return `${header}\n\n${result.todos.map(prettyTodoLine).join('\n')}`;
  },

  formatSearch(result) {
    const header = `  ${bold('Search:')} ${cyan(`"${result.query}"`)} ${dim(`(${result.results.length} results)`)}`;
    if (result.results.length === 0) return `${header}\n\n  ${dim('(none)')}`;
    const lines = result.results.map((r) => {
      const icon = stateIcon(r);
      const name = isClosed(r) ? dim(r.name) : bold(r.name);
      const parts = [name, dim(r.list)];
      if (r.project) parts.push(gray(`[${r.project}]`));
      if (r.area) parts.push(dim(`{${r.area}}`));
      return `  ${icon}  ${parts.join('  ')}`;
    });
    return `${header}\n\n${lines.join('\n')}`;
  },

  formatProjects(result) {
    const title = result.area ? `Projects in "${result.area}"` : 'All projects';
    const header = `  ${bold(title)} ${dim(`(${result.projects.length})`)}`;
    if (result.projects.length === 0) return `${header}\n\n  ${dim('(none)')}`;
    const lines = result.projects.map((p) => {
      const parts = [`  ${cyan('\u25B8')}  ${bold(p.name)}`];
      if (p.area !== undefined) parts[0] += `  ${dim(p.area)}`;
      if (p.tags) parts[0] += `  ${cyan(hashTags(p.tags))}`;
      if (p.notes) parts.push(`     ${dim(firstLine(p.notes))}`);
      return parts.join('\n');
    });
    return `${header}\n\n${lines.join('\n')}`;
  },

  formatProjectTodos(result) {
    const header = `  ${bold(`Project: ${result.project}`)} ${dim(`(${result.todos.length} todos)`)}`;
    if (result.todos.length === 0) return `${header}\n\n  ${dim('(none)')}`;
    return `${header}\n\n${result.todos.map(prettyTodoLine).join('\n')}`;
  },

  formatAreaTodos(result) {
    const header = `  ${bold(`Area: ${result.area}`)} ${dim(`(${result.todos.length} todos)`)}`;
    if (result.todos.length === 0) return `${header}\n\n  ${dim('(none)')}`;
    return `${header}\n\n${result.todos.map(prettyTodoLine).join('\n')}`;
  },

  formatTags(result) {
    const header = `  ${bold('Tags')} ${dim(`(${result.tags.length})`)}`;
    if (result.tags.length === 0) return `${header}\n  ${dim('(none)')}`;
    return `${header}\n  ${result.tags.map((t) => cyan(t)).join(dim(' \u00B7 '))}`;
  },

  formatAreas(result) {
    const header = `  ${bold('Areas')} ${dim(`(${result.areas.length})`)}`;
    if (result.areas.length === 0) return `${header}\n  ${dim('(none)')}`;
    return `${header}\n  ${result.areas.map((a) => cyan(a)).join(dim(' \u00B7 '))}`;
  },

  formatAction(result) {
    const head = `  ${green('\u2713')}  ${result.message}`;
    const failed = failedLines(result, `  ${red('\u2717')}  `);
    return failed.length > 0 ? [head, ...failed].join('\n') : head;
  },
};

// ── Table formatters ───────────────────────────────────────────

function tableRow(cols: string[], widths: number[]): string {
  return `  ${cols.map((c, i) => truncate(c, widths[i]).padEnd(widths[i])).join('  ')}`;
}

const tableFormatters: Formatters = {
  formatTodos(result) {
    const header = `  ${bold(result.list)} ${dim(`(${result.todos.length} todos)`)}`;
    if (result.todos.length === 0) return `${header}\n\n  ${dim('(none)')}`;
    const W = [3, 40, 12, 15, 20];
    const hdr = dim(tableRow(['', 'NAME', 'DUE', 'PROJECT', 'TAGS'], W));
    const rows = result.todos.map((t) => {
      const icon = stateIcon(t);
      const name = truncate(t.name, W[1]);
      const line = `  ${icon}${' '.repeat(W[0] - 1)} ${name.padEnd(W[1])}  ${(t.dueDate || '').padEnd(W[2])}  ${truncate(t.project || '', W[3]).padEnd(W[3])}  ${t.tags || ''}`;
      return isClosed(t) ? dim(line) : line;
    });
    return `${header}\n\n${hdr}\n${rows.join('\n')}`;
  },

  formatSearch(result) {
    const header = `  ${bold('Search:')} ${cyan(`"${result.query}"`)} ${dim(`(${result.results.length} results)`)}`;
    if (result.results.length === 0) return `${header}\n\n  ${dim('(none)')}`;
    const W = [3, 40, 12, 15, 15];
    const hdr = dim(tableRow(['', 'NAME', 'LIST', 'PROJECT', 'AREA'], W));
    const rows = result.results.map((r) => {
      const icon = stateIcon(r);
      const line = `  ${icon}${' '.repeat(W[0] - 1)} ${truncate(r.name, W[1]).padEnd(W[1])}  ${r.list.padEnd(W[2])}  ${(r.project || '').padEnd(W[3])}  ${r.area || ''}`;
      return isClosed(r) ? dim(line) : line;
    });
    return `${header}\n\n${hdr}\n${rows.join('\n')}`;
  },

  formatProjects(result) {
    const title = result.area ? `Projects in "${result.area}"` : 'All projects';
    const header = `  ${bold(title)} ${dim(`(${result.projects.length})`)}`;
    if (result.projects.length === 0) return `${header}\n\n  ${dim('(none)')}`;
    const W = [3, 40, 20, 30];
    const hdr = dim(tableRow(['', 'NAME', 'AREA', 'NOTES'], W));
    const rows = result.projects.map((p) => {
      return `  ${cyan('\u25B8')}${' '.repeat(W[0] - 1)} ${truncate(p.name, W[1]).padEnd(W[1])}  ${(p.area || '').padEnd(W[2])}  ${p.notes ? firstLine(p.notes, W[3]) : ''}`;
    });
    return `${header}\n\n${hdr}\n${rows.join('\n')}`;
  },

  formatProjectTodos(result) {
    const header = `  ${bold(`Project: ${result.project}`)} ${dim(`(${result.todos.length} todos)`)}`;
    if (result.todos.length === 0) return `${header}\n\n  ${dim('(none)')}`;
    const W = [3, 50, 12, 20];
    const hdr = dim(tableRow(['', 'NAME', 'DUE', 'TAGS'], W));
    const rows = result.todos.map((t) => {
      const icon = stateIcon(t);
      const line = `  ${icon}${' '.repeat(W[0] - 1)} ${truncate(t.name, W[1]).padEnd(W[1])}  ${(t.dueDate || '').padEnd(W[2])}  ${t.tags || ''}`;
      return isClosed(t) ? dim(line) : line;
    });
    return `${header}\n\n${hdr}\n${rows.join('\n')}`;
  },

  formatAreaTodos(result) {
    const header = `  ${bold(`Area: ${result.area}`)} ${dim(`(${result.todos.length} todos)`)}`;
    if (result.todos.length === 0) return `${header}\n\n  ${dim('(none)')}`;
    const W = [3, 50, 12, 20];
    const hdr = dim(tableRow(['', 'NAME', 'DUE', 'TAGS'], W));
    const rows = result.todos.map((t) => {
      const icon = stateIcon(t);
      const line = `  ${icon}${' '.repeat(W[0] - 1)} ${truncate(t.name, W[1]).padEnd(W[1])}  ${(t.dueDate || '').padEnd(W[2])}  ${t.tags || ''}`;
      return isClosed(t) ? dim(line) : line;
    });
    return `${header}\n\n${hdr}\n${rows.join('\n')}`;
  },

  formatTags: prettyFormatters.formatTags,
  formatAreas: prettyFormatters.formatAreas,
  formatAction: prettyFormatters.formatAction,
};

// ── Plain formatters ───────────────────────────────────────────

function plainTodoLine(t: TodoItem): string {
  const parts = [t.name];
  if (t.someday) parts.push('someday');
  if (t.project) parts.push(`[${t.project}]`);
  if (t.dueDate) parts.push(t.dueDate);
  if (t.tags)
    parts.push(
      t.tags
        .split(',')
        .map((tag) => `#${tag.trim()}`)
        .join(' '),
    );
  const lines = [`${checkbox(t)} ${parts.join(' \u2014 ')}`];
  if (t.notes) lines.push(`    ${firstLine(t.notes)}`);
  return lines.join('\n');
}

const plainFormatters: Formatters = {
  formatTodos(result) {
    const header = `${result.list} (${result.todos.length} todos)`;
    if (result.todos.length === 0) return `${header}\n\n(none)`;
    return `${header}\n\n${result.todos.map(plainTodoLine).join('\n')}`;
  },

  formatSearch(result) {
    const header = `Search: "${result.query}" (${result.results.length} results)`;
    if (result.results.length === 0) return `${header}\n\n(none)`;
    const lines = result.results.map((r) => {
      const proj = r.project ? `  [${r.project}]` : '';
      const area = r.area ? `  {${r.area}}` : '';
      return `${checkbox(r)} ${r.name}  [${r.list}]${proj}${area}`;
    });
    return `${header}\n\n${lines.join('\n')}`;
  },

  formatProjects(result) {
    const title = result.area ? `Projects in "${result.area}"` : 'All projects';
    const header = `${title} (${result.projects.length})`;
    if (result.projects.length === 0) return `${header}\n\n(none)`;
    const lines = result.projects.map((p) => {
      const parts = [p.name];
      if (p.area !== undefined) parts.push(`[${p.area}]`);
      if (p.tags) parts.push(hashTags(p.tags));
      const line = [parts.join('  ')];
      if (p.notes) line.push(`    ${firstLine(p.notes)}`);
      return line.join('\n');
    });
    return `${header}\n\n${lines.join('\n')}`;
  },

  formatProjectTodos(result) {
    const header = `Project: ${result.project} (${result.todos.length} todos)`;
    if (result.todos.length === 0) return `${header}\n\n(none)`;
    return `${header}\n\n${result.todos.map(plainTodoLine).join('\n')}`;
  },

  formatAreaTodos(result) {
    const header = `Area: ${result.area} (${result.todos.length} todos)`;
    if (result.todos.length === 0) return `${header}\n\n(none)`;
    return `${header}\n\n${result.todos.map(plainTodoLine).join('\n')}`;
  },

  formatTags(result) {
    if (result.tags.length === 0) return 'Tags (0)\n(none)';
    return `Tags (${result.tags.length})\n${result.tags.join(', ')}`;
  },

  formatAreas(result) {
    if (result.areas.length === 0) return 'Areas (0)\n(none)';
    return `Areas (${result.areas.length})\n${result.areas.join(', ')}`;
  },

  formatAction(result) {
    const failed = failedLines(result, 'FAILED ');
    return failed.length > 0 ? [result.message, ...failed].join('\n') : result.message;
  },
};

// ── Selector ───────────────────────────────────────────────────

const formatterMap: Record<FormatStyle, Formatters> = {
  pretty: prettyFormatters,
  table: tableFormatters,
  plain: plainFormatters,
};

export function getFormatters(style: FormatStyle = 'pretty'): Formatters {
  return formatterMap[style];
}

// ── Backward-compatible named exports (use pretty as default) ──

export const formatTodos = prettyFormatters.formatTodos;
export const formatSearch = prettyFormatters.formatSearch;
export const formatProjects = prettyFormatters.formatProjects;
export const formatProjectTodos = prettyFormatters.formatProjectTodos;
export const formatAreaTodos = prettyFormatters.formatAreaTodos;
export const formatTags = prettyFormatters.formatTags;
export const formatAreas = prettyFormatters.formatAreas;
export const formatAction = prettyFormatters.formatAction;
