import type { TodoItem } from '../types.js';

/**
 * What happened to a todo between two refreshes. The point of `watch` is to see an agent
 * work, so a todo it just added or just ticked off is highlighted for a while.
 */
export type MarkKind = 'new' | 'done' | 'reopened' | 'changed';

export interface Mark {
  kind: MarkKind;
  /** When the change was seen, ms since epoch. */
  at: number;
}

export type Marks = Map<string, Mark>;

/** How long a change stays highlighted. */
export const MARK_MS = 30_000;

export const isOpen = (todo: TodoItem) => todo.status === 'open';

function changeOf(before: TodoItem, after: TodoItem): MarkKind | undefined {
  if (isOpen(before) !== isOpen(after)) return isOpen(after) ? 'reopened' : 'done';
  if (
    before.name !== after.name ||
    before.notes !== after.notes ||
    before.dueDate !== after.dueDate ||
    before.tags !== after.tags ||
    (before.when ?? '') !== (after.when ?? '') ||
    before.someday !== after.someday ||
    before.evening !== after.evening ||
    before.status !== after.status
  ) {
    return 'changed';
  }
  return undefined;
}

/**
 * Marks for `next`, compared with the previous snapshot. The first load marks nothing — every
 * todo would be "new" otherwise. Marks older than `MARK_MS` and marks of todos that are gone
 * are dropped; an unchanged todo keeps the mark it already had until it expires.
 */
export function trackChanges(
  prev: TodoItem[] | undefined,
  next: TodoItem[],
  marks: Marks,
  now: number,
): Marks {
  const result: Marks = new Map();
  if (!prev) return result;
  const before = new Map(prev.map((todo) => [todo.id, todo]));
  for (const todo of next) {
    const old = before.get(todo.id);
    const kind = old ? changeOf(old, todo) : 'new';
    if (kind) {
      result.set(todo.id, { kind, at: now });
      continue;
    }
    const kept = marks.get(todo.id);
    if (kept && now - kept.at < MARK_MS) result.set(todo.id, kept);
  }
  return result;
}

/** A mark that is still worth drawing at `now`. */
export function liveMark(marks: Marks, id: string, now: number): Mark | undefined {
  const mark = marks.get(id);
  return mark && now - mark.at < MARK_MS ? mark : undefined;
}
