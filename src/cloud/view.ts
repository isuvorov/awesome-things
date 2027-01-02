import { AmbiguousError, NotFoundError } from '../api/errors.js';
import type { ProjectItem, TodoDetails, TodoItem } from '../types.js';
import { formatDay, formatInstant, today } from './dates.js';
import type { CloudArea, CloudState, CloudTask } from './state.js';

/** The status words AppleScript prints, so both backends filter and format the same way. */
export function statusName(status: number): string {
  return status === 3 ? 'completed' : status === 2 ? 'canceled' : 'open';
}

export type ListName = 'inbox' | 'today' | 'anytime' | 'upcoming' | 'someday' | 'logbook';

const effectiveDay = (t: CloudTask) => t.todayRef ?? t.scheduled;

/** Project of a todo — directly, or through the heading it sits under. */
export function projectOf(state: CloudState, t: CloudTask): CloudTask | undefined {
  const direct = t.projectIds[0];
  if (direct) return state.tasks.get(direct);
  const heading = t.headingIds[0] ? state.tasks.get(t.headingIds[0]) : undefined;
  const viaHeading = heading?.projectIds[0];
  return viaHeading ? state.tasks.get(viaHeading) : undefined;
}

/** The area of a todo, or of the project it lives in — what Things shows. */
export function areaOf(state: CloudState, t: CloudTask): CloudArea | undefined {
  const own = t.areaIds[0];
  if (own) return state.areas.get(own);
  const project = projectOf(state, t);
  const inherited = project?.areaIds[0];
  return inherited ? state.areas.get(inherited) : undefined;
}

/**
 * A todo the ops may act on: not a project or heading, not a repeating template. An untitled
 * todo counts — Things lists it too.
 */
function isVisibleTodo(t: CloudTask): boolean {
  return t.type === 0 && !t.repeatTemplate;
}

/** Trashed, or inside a trashed / finished project or heading — gone from every list. */
function isHidden(state: CloudState, t: CloudTask): boolean {
  if (t.trashed) return true;
  for (const id of [...t.projectIds, ...t.headingIds]) {
    const parent = state.tasks.get(id);
    if (!parent || parent.trashed || parent.status !== 0) return true;
    if (parent.type === 2 && parent.projectIds[0]) {
      const project = state.tasks.get(parent.projectIds[0]);
      if (!project || project.trashed || project.status !== 0) return true;
    }
  }
  return false;
}

/**
 * The one list an open todo or project shows up in, as AppleScript reports it — `null` when it
 * is in none. Checked against a real account (`bun run test:readonly`):
 * - a repeating template shows only in Upcoming, on the day of its next instance
 * - a date puts todos and projects in Today / Upcoming, whatever else they say
 * - Someday holds loose someday todos and someday projects; a someday todo inside a project,
 *   and any undated todo of a someday project, is in no list at all
 * - Anytime holds undated todos only, never projects
 */
export function listOf(
  state: CloudState,
  t: CloudTask,
  now = new Date(),
): Exclude<ListName, 'logbook'> | null {
  const day = effectiveDay(t);
  if (t.repeatTemplate) return day !== null && day > today(now) ? 'upcoming' : null;
  if (t.start === 0) return t.type === 0 ? 'inbox' : null;
  if (day !== null) return day <= today(now) ? 'today' : 'upcoming';
  const project = projectOf(state, t);
  if (t.start === 2) return project ? null : 'someday';
  if (t.type !== 0 || project?.start === 2) return null;
  return 'anytime';
}

export function inList(state: CloudState, t: CloudTask, list: ListName, now = new Date()): boolean {
  if ((t.type !== 0 && t.type !== 1) || isHidden(state, t)) return false;
  if (list === 'logbook') return isVisibleTodo(t) && t.status !== 0;
  if (t.status !== 0) return false;
  const own = listOf(state, t, now);
  // Anytime shows Today's todos too.
  return own === list || (list === 'anytime' && own === 'today' && t.type === 0);
}

/** Open, visible todos — what AppleScript's search walks through. */
export function openTodos(state: CloudState): CloudTask[] {
  return [...state.tasks.values()].filter(
    (t) => isVisibleTodo(t) && !isHidden(state, t) && t.status === 0,
  );
}

/** Every visible todo of a project (or under its headings), finished ones included. */
export function projectTodos(state: CloudState, projectId: string): CloudTask[] {
  return [...state.tasks.values()]
    .filter((t) => isVisibleTodo(t) && !t.trashed && projectOf(state, t)?.id === projectId)
    .sort(byIndex);
}

export const byIndex = (a: CloudTask, b: CloudTask) => a.index - b.index;

export const byCompletion = (a: CloudTask, b: CloudTask) => (b.completed ?? 0) - (a.completed ?? 0);

/** Projects in AppleScript's order: by id, byte for byte. */
export const byId = (a: CloudTask, b: CloudTask) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function compareKeys(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) {
    const x = a[i] as number;
    const y = b[i] as number;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

/**
 * The order Things shows a list in, which is the order AppleScript returns it in. Lists other
 * than Inbox are grouped like the sidebar: no area first, then areas in their order; inside an
 * area its own todos first, then each project (by the project's index).
 */
export function listOrder(
  state: CloudState,
  list: ListName,
): (a: CloudTask, b: CloudTask) => number {
  if (list === 'logbook') return byCompletion;
  const rank = new Map(
    [...state.areas.values()].sort((a, b) => a.index - b.index).map((a, i) => [a.id, i]),
  );
  const group = (t: CloudTask): number[] => {
    const area = areaOf(state, t);
    const project = t.type === 1 ? t : projectOf(state, t);
    return [area ? (rank.get(area.id) ?? rank.size) : -1, project ? project.index : -Infinity];
  };
  const day = (t: CloudTask) => effectiveDay(t) ?? 0;
  const key = (t: CloudTask): number[] => {
    if (list === 'inbox') return [t.index, -(t.created ?? 0)];
    // Today: the evening last; inside a group, what arrived on Today most recently first.
    if (list === 'today') return [t.evening, ...group(t), -day(t), t.todayIndex];
    if (list === 'upcoming') return [day(t), ...group(t), t.index];
    return [...group(t), t.index];
  };
  return (a, b) => compareKeys(key(a), key(b));
}

/** Comma-joined like AppleScript's `tag names`. */
export function tagNames(state: CloudState, t: CloudTask): string {
  return t.tagIds
    .map((id) => state.tags.get(id)?.title)
    .filter(Boolean)
    .join(', ');
}

export function toTodoItem(state: CloudState, t: CloudTask): TodoItem {
  const open = t.status === 0;
  const day = effectiveDay(t);
  return {
    id: t.id,
    name: t.title,
    status: statusName(t.status),
    notes: t.notes,
    dueDate: formatDay(t.deadline),
    tags: tagNames(state, t),
    project: projectOf(state, t)?.title ?? '',
    when: formatDay(day),
    // The todo's own state: inside a project it is in no list, yet Things draws it as Someday.
    ...(open && t.start === 2 && day === null ? { someday: true as const } : {}),
    ...(open && t.evening === 1 && day !== null ? { evening: true as const } : {}),
    ...(!open && t.completed ? { completedAt: new Date(t.completed * 1000).toISOString() } : {}),
  };
}

export function toTodoDetails(state: CloudState, t: CloudTask): TodoDetails {
  return {
    ...toTodoItem(state, t),
    when: formatDay(effectiveDay(t)),
    area: areaOf(state, t)?.title ?? '',
    created: formatInstant(t.created),
    modified: formatInstant(t.modified),
    completed: formatInstant(t.completed),
  };
}

export function toProjectItem(state: CloudState, p: CloudTask): ProjectItem {
  return {
    id: p.id,
    name: p.title,
    status: statusName(p.status),
    notes: p.notes,
    area: p.areaIds[0] ? (state.areas.get(p.areaIds[0])?.title ?? '') : '',
    tags: tagNames(state, p),
  };
}

// ── Resolving what the caller names ─────────────────────────────

/** Exact case first, then any case — the rule resolveProjectId set for the AppleScript backend. */
function byName<T extends { id: string; title: string }>(items: T[], name: string): T[] {
  const exact = items.filter((i) => i.title === name);
  if (exact.length > 0) return exact;
  const lower = name.toLowerCase();
  return items.filter((i) => i.title.toLowerCase() === lower);
}

function pick<T extends { id: string; title: string }>(
  items: T[],
  name: string,
  noun: string,
  describe: (item: T) => string = (i) => `${i.id} "${i.title}"`,
): T {
  const candidates = byName(items, name);
  if (candidates.length === 1) return candidates[0] as T;
  if (candidates.length > 1) {
    throw new AmbiguousError(
      `${candidates.length} ${noun}s match "${name}" — pass the id of one: ${candidates.map(describe).join('; ')}`,
    );
  }
  const byId = items.find((i) => i.id === name);
  if (byId) return byId;
  throw new NotFoundError(`${noun[0]?.toUpperCase()}${noun.slice(1)} not found: "${name}"`);
}

export function findProject(state: CloudState, nameOrId: string): CloudTask {
  const projects = [...state.tasks.values()].filter(
    (t) => t.type === 1 && !t.trashed && !t.repeatTemplate,
  );
  // Prefer an open project over a finished one of the same name.
  const open = projects.filter((p) => p.status === 0);
  const pool = byName(open, nameOrId).length > 0 ? open : projects;
  return pick(pool, nameOrId, 'project', (p) => {
    const area = p.areaIds[0] ? state.areas.get(p.areaIds[0])?.title : '';
    return `${p.id} "${p.title}"${area ? ` in area "${area}"` : ''}`;
  });
}

export function findArea(state: CloudState, nameOrId: string): CloudArea {
  return pick([...state.areas.values()], nameOrId, 'area');
}

/**
 * A todo by id, or by name the way `to do named "X"` reads it — except that two open todos
 * with one name are an error, not a coin toss.
 */
export function findTodo(
  state: CloudState,
  args: { id?: string; name?: string; todo_name?: string },
): CloudTask {
  if (args.id) {
    const t = state.tasks.get(args.id);
    if (!t || t.type !== 0 || t.trashed) throw new NotFoundError(`Todo not found: ${args.id}`);
    return t;
  }
  const name = args.todo_name ?? args.name;
  if (!name) throw new Error('Either id or name must be provided');
  const todos = [...state.tasks.values()].filter((t) => isVisibleTodo(t) && !t.trashed);
  const named = todos.filter((t) => t.title === name);
  const open = named.filter((t) => t.status === 0);
  const pool = open.length > 0 ? open : named;
  if (pool.length === 1) return pool[0] as CloudTask;
  if (pool.length > 1) {
    throw new AmbiguousError(
      `${pool.length} todos are named "${name}" — pass the id of one: ${pool.map((t) => t.id).join(', ')}`,
    );
  }
  throw new NotFoundError(`Todo not found: "${name}"`);
}

export function todoLabel(args: { id?: string; name?: string; todo_name?: string }): string {
  const name = args.todo_name ?? args.name;
  return name ? `"${name}"` : `id:${args.id}`;
}
