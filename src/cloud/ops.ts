import { runBatch } from '../api/batch.js';
import { NotFoundError } from '../api/errors.js';
import { filterTodosByStatus } from '../tools/parsers.js';
import type {
  ActionResult,
  CancelTodoArgs,
  CompleteTodoArgs,
  CreateAreaArgs,
  CreateProjectArgs,
  CreateTodoArgs,
  DeleteProjectArgs,
  DeleteTodoArgs,
  GetAreaTodosArgs,
  GetAreaTodosResult,
  GetProjectTodosArgs,
  GetProjectTodosResult,
  GetTodoArgs,
  GetTodoResult,
  ListAreasResult,
  ListProjectsArgs,
  ListProjectsResult,
  ListTagsResult,
  ListTodosArgs,
  ListTodosResult,
  MoveProjectToAreaArgs,
  MoveTodoArgs,
  MoveTodoToAreaArgs,
  MoveTodoToProjectArgs,
  RemoveProjectFromAreaArgs,
  RemoveTodoFromProjectArgs,
  SearchResultItem,
  SearchTodosArgs,
  SearchTodosResult,
  UpdateProjectArgs,
  UpdateTodoArgs,
} from '../types.js';
import type { RawItem } from './client.js';
import { addDays, parseDeadline, parseWhen, type Schedule, today } from './dates.js';
import { newCloudId } from './ids.js';
import { cloudSession } from './session.js';
import type { CloudState, CloudTask } from './state.js';
import {
  byId,
  byIndex,
  findArea,
  findProject,
  findTodo,
  inList,
  type ListName,
  listOf,
  listOrder,
  openTodos,
  projectTodos,
  todoLabel,
  toProjectItem,
  toTodoDetails,
  toTodoItem,
} from './view.js';

// ── Wire payloads ───────────────────────────────────────────────

const now = () => Date.now() / 1000;

/** CRC-32 of the UTF-8 text — the apps check a note against it. */
function crc32(s: string): number {
  let c = 0xffffffff;
  for (const b of new TextEncoder().encode(s)) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

const note = (text: string) => ({ _t: 'tx', ch: text ? crc32(text) : 0, v: text, t: 1 });
const extension = () => ({ sn: {}, _t: 'oo' });

const task = (uuid: string, t: number, p: Record<string, unknown>): RawItem => ({
  uuid,
  t,
  e: 'Task6',
  p,
});

/** Every field a new Task6 carries — the apps expect the full record, not a sparse one. */
function newTaskPayload(fields: {
  title: string;
  type: number;
  notes?: string;
  schedule: Schedule;
  deadline?: number | null;
  areaIds?: string[];
  projectIds?: string[];
  tagIds?: string[];
  index: number;
}): Record<string, unknown> {
  const { schedule } = fields;
  return {
    tp: fields.type,
    tt: fields.title,
    nt: note(fields.notes ?? ''),
    ss: 0,
    tr: false,
    st: schedule.st,
    sr: schedule.sr,
    tir: schedule.tir,
    sb: schedule.sb,
    ato: schedule.ato,
    dd: fields.deadline ?? null,
    ar: fields.areaIds ?? [],
    pr: fields.projectIds ?? [],
    agr: [],
    tg: fields.tagIds ?? [],
    ix: fields.index,
    ti: 0,
    cd: now(),
    md: null,
    sp: null,
    dds: null,
    rt: [],
    rmd: null,
    dl: [],
    icp: false,
    do: 0,
    lai: null,
    lt: false,
    icc: 0,
    icsd: null,
    rp: null,
    acrd: null,
    rr: null,
    xx: extension(),
  };
}

function checklistItems(taskId: string, titles: string[]): RawItem[] {
  const created = now();
  return titles.map((title, i) => ({
    uuid: newCloudId(),
    t: 0,
    e: 'ChecklistItem3',
    p: {
      cd: created,
      md: null,
      tt: title,
      ss: 0,
      sp: null,
      ix: i,
      ts: [taskId],
      lt: false,
      xx: extension(),
    },
  }));
}

/** A new item goes on top, like the apps put it: one index below the current first one. */
function topIndex(state: CloudState, match: (t: CloudTask) => boolean): number {
  let min: number | null = null;
  for (const t of state.tasks.values()) {
    if (!t.trashed && t.status === 0 && match(t) && (min === null || t.index < min)) min = t.index;
  }
  return min === null ? 1 : Math.max(min - 1, 1);
}

/**
 * Tag names → ids. AppleScript's `set tag names` creates a missing tag on the fly, so a missing
 * tag is created here too — in the same commit as the todo that uses it.
 */
function tagIds(state: CloudState, names: string[], items: RawItem[]): string[] {
  const out: string[] = [];
  for (const raw of names) {
    const name = raw.trim();
    if (!name) continue;
    const tags = [...state.tags.values()];
    const found =
      tags.find((t) => t.title === name) ??
      tags.find((t) => t.title.toLowerCase() === name.toLowerCase());
    const pending = items.find((i) => i.e === 'Tag4' && i.p?.tt === name);
    const id = found?.id ?? pending?.uuid ?? newCloudId();
    if (!found && !pending) {
      items.push({
        uuid: id,
        t: 0,
        e: 'Tag4',
        p: { tt: name, ix: 0, sh: null, pn: [], xx: extension() },
      });
    }
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

/** Moving into a container takes a todo out of the Inbox — Things has no "project todo in Inbox". */
const leaveInbox = (t: CloudTask) => (t.start === 0 ? { st: 1 } : {});

/** List-or-when of create_todo → cloud schedule. A container without either means Anytime. */
function scheduleFor(list: string | undefined, hasContainer: boolean): Schedule {
  if (list) return parseWhen(list === 'inbox' && hasContainer ? 'anytime' : list);
  return parseWhen(hasContainer ? 'anytime' : 'inbox');
}

const write = <T>(build: (state: CloudState) => { items: RawItem[]; result: T }) =>
  cloudSession().write(build);
const read = <T>(fn: (state: CloudState) => T) => cloudSession().read(fn);

/** One edit of one existing todo — the shape most operations here boil down to. */
function editTodo(
  args: { id?: string; name?: string; todo_name?: string },
  change: (state: CloudState, t: CloudTask, items: RawItem[]) => Record<string, unknown> | null,
  message: (t: CloudTask) => string,
): Promise<ActionResult> {
  return write((state) => {
    const t = findTodo(state, args);
    const items: RawItem[] = [];
    const p = change(state, t, items);
    if (p) items.push(task(t.id, 1, { ...p, md: now() }));
    return { items, result: { message: message(t), id: t.id } };
  });
}

// ── Todos ───────────────────────────────────────────────────────

export function createTodo(args: CreateTodoArgs): Promise<ActionResult> {
  return write((state) => {
    const items: RawItem[] = [];
    const project = args.project ? findProject(state, args.project) : undefined;
    const area = !project && args.area ? findArea(state, args.area) : undefined;
    const schedule = args.when
      ? parseWhen(args.when)
      : scheduleFor(args.list, Boolean(project || area));
    const id = newCloudId();
    items.push(
      task(
        id,
        0,
        newTaskPayload({
          title: args.name,
          type: 0,
          notes: args.notes,
          schedule,
          deadline: args.due_date ? parseDeadline(args.due_date) : null,
          projectIds: project ? [project.id] : [],
          areaIds: area ? [area.id] : [],
          tagIds: tagIds(state, args.tags ?? [], items),
          index: topIndex(state, (t) =>
            project ? t.projectIds.includes(project.id) : t.type === 0,
          ),
        }),
      ),
    );
    items.push(...checklistItems(id, args.checklist ?? []));
    const suffix = args.project
      ? ` in project "${args.project}"`
      : args.area
        ? ` in area "${args.area}"`
        : '';
    return { items, result: { message: `Created todo: ${args.name}${suffix}`, id } };
  });
}

export function listTodos(args: ListTodosArgs): Promise<ListTodosResult> {
  const list = args.list as ListName;
  return read((state) => {
    const todos = [...state.tasks.values()]
      .filter((t) => inList(state, t, list))
      .sort(listOrder(state, list))
      .map((t) => toTodoItem(state, t));
    const listName = list.charAt(0).toUpperCase() + list.slice(1);
    return { list: listName, todos: filterTodosByStatus(todos, args.status) };
  });
}

export function getTodo(args: GetTodoArgs): Promise<GetTodoResult> {
  return read((state) => {
    const t = state.tasks.get(args.id);
    if (!t || t.type !== 0) throw new NotFoundError(`Todo not found: ${args.id}`);
    return { todo: toTodoDetails(state, t) };
  });
}

export async function completeTodo(args: CompleteTodoArgs): Promise<ActionResult> {
  if (args.ids?.length) return runBatch(args.ids, args, completeTodo, 'Completed');
  return editTodo(
    args,
    () => ({ ss: 3, sp: now() }),
    () => `Completed todo: ${todoLabel(args)}`,
  );
}

/** Logbook as "not going to happen" — see the AppleScript twin for why it is not complete. */
export async function cancelTodo(args: CancelTodoArgs): Promise<ActionResult> {
  if (args.ids?.length) return runBatch(args.ids, args, cancelTodo, 'Cancelled');
  return editTodo(
    args,
    () => ({ ss: 2, sp: now() }),
    () => `Cancelled todo: ${todoLabel(args)}`,
  );
}

/** To the Trash (`tr`), never a hard delete — Things can still restore it. */
export async function deleteTodo(args: DeleteTodoArgs): Promise<ActionResult> {
  if (args.ids?.length) return runBatch(args.ids, args, deleteTodo, 'Deleted');
  return editTodo(
    args,
    () => ({ tr: true }),
    () => `Deleted todo ${todoLabel(args)} (moved to Trash)`,
  );
}

export async function updateTodo(args: UpdateTodoArgs): Promise<ActionResult> {
  if (args.ids?.length) return runBatch(args.ids, args, updateTodo, 'Updated');

  const touches =
    args.new_name ||
    args.new_notes !== undefined ||
    args.new_due_date !== undefined ||
    args.new_tags ||
    args.new_when !== undefined ||
    args.new_checklist !== undefined;
  if (!touches) return { message: `No updates specified for todo: ${todoLabel(args)}` };

  return editTodo(
    args,
    (state, t, items) => {
      const p: Record<string, unknown> = {};
      if (args.new_name) p.tt = args.new_name;
      if (args.new_notes !== undefined) p.nt = note(args.new_notes);
      if (args.new_due_date !== undefined) p.dd = parseDeadline(args.new_due_date);
      if (args.new_tags) p.tg = tagIds(state, args.new_tags, items);
      if (args.new_when !== undefined) Object.assign(p, parseWhen(args.new_when));
      if (args.new_checklist !== undefined) {
        // Checklists exist natively in the cloud — no URL token needed. Replace = delete + add.
        for (const c of state.checklist.values()) {
          if (c.taskIds.includes(t.id))
            items.push({ uuid: c.id, t: 2, e: 'ChecklistItem3', p: {} });
        }
        items.push(...checklistItems(t.id, args.new_checklist));
      }
      return p;
    },
    () => `Updated todo: ${todoLabel(args)}`,
  );
}

const LIST_LABEL: Record<string, string> = {
  inbox: 'Inbox',
  today: 'Today',
  anytime: 'Anytime',
  upcoming: 'Upcoming',
  someday: 'Someday',
};

export function searchTodos(args: SearchTodosArgs): Promise<SearchTodosResult> {
  const query = args.query.trim().toLowerCase();
  if (!query) throw new Error('Search query must not be blank');
  return read((state) => {
    const results: SearchResultItem[] = openTodos(state)
      .filter((t) => t.title.toLowerCase().includes(query))
      .sort(byIndex)
      .map((t) => {
        const item = toTodoDetails(state, t);
        return {
          id: item.id,
          list: LIST_LABEL[listOf(state, t) ?? ''] ?? '',
          name: item.name,
          status: item.status,
          notes: item.notes,
          dueDate: item.dueDate,
          tags: item.tags,
          project: item.project,
          area: item.area,
        };
      });
    return { query: args.query, results };
  });
}

// ── Projects ────────────────────────────────────────────────────

export function createProject(args: CreateProjectArgs): Promise<ActionResult> {
  return write((state) => {
    const items: RawItem[] = [];
    const area = args.area ? findArea(state, args.area) : undefined;
    const projectId = newCloudId();
    items.push(
      task(
        projectId,
        0,
        newTaskPayload({
          title: args.name,
          type: 1,
          notes: args.notes,
          schedule: parseWhen('anytime'),
          areaIds: area ? [area.id] : [],
          index: topIndex(state, (t) => t.type === 1),
        }),
      ),
    );

    // The project and all its todos are one commit: Things never sees a half-built project.
    const todoIds: string[] = [];
    (args.todos ?? []).forEach((todo, i) => {
      const spec = typeof todo === 'string' ? { name: todo } : todo;
      const id = newCloudId();
      items.push(
        task(
          id,
          0,
          newTaskPayload({
            title: spec.name,
            type: 0,
            notes: spec.notes,
            schedule: parseWhen(spec.when ?? 'anytime'),
            deadline: spec.due_date ? parseDeadline(spec.due_date) : null,
            projectIds: [projectId],
            tagIds: tagIds(state, spec.tags ?? [], items),
            index: i + 1,
          }),
        ),
      );
      items.push(...checklistItems(id, spec.checklist ?? []));
      todoIds.push(id);
    });

    const suffix = args.area ? ` in area "${args.area}"` : '';
    const todosSuffix = todoIds.length > 0 ? ` with ${todoIds.length} todos` : '';
    return {
      items,
      result: {
        message: `Created project: ${args.name}${suffix}${todosSuffix}`,
        id: projectId,
        ...(todoIds.length > 0 ? { ids: todoIds } : {}),
      },
    };
  });
}

/** Trashing the project hides its todos with it, as in the app. */
export function deleteProject(args: DeleteProjectArgs): Promise<ActionResult> {
  const label = args.project_name ? `"${args.project_name}"` : `id:${args.id}`;
  return write((state) => {
    const project = findProject(state, (args.id ?? args.project_name) as string);
    return {
      items: [task(project.id, 1, { tr: true, md: now() })],
      result: { message: `Deleted project ${label} (moved to Trash)`, id: project.id },
    };
  });
}

export function updateProject(args: UpdateProjectArgs): Promise<ActionResult> {
  const label = `"${args.project_name}"`;
  return write<ActionResult>((state) => {
    const project = findProject(state, args.project_name);
    const items: RawItem[] = [];
    const p: Record<string, unknown> = {};
    if (args.new_name) p.tt = args.new_name;
    if (args.new_notes !== undefined) p.nt = note(args.new_notes);
    if (args.new_due_date !== undefined) p.dd = parseDeadline(args.new_due_date);
    if (args.new_tags) p.tg = tagIds(state, args.new_tags, items);
    if (args.new_area !== undefined) {
      p.ar = args.new_area === 'none' ? [] : [findArea(state, args.new_area).id];
    }
    if (Object.keys(p).length === 0) {
      return { items: [], result: { message: `No updates specified for project: ${label}` } };
    }
    items.push(task(project.id, 1, { ...p, md: now() }));
    return { items, result: { message: `Updated project: ${label}`, id: project.id } };
  });
}

export function listProjects(args: ListProjectsArgs): Promise<ListProjectsResult> {
  return read((state) => {
    const projects = [...state.tasks.values()]
      // Repeating projects included: AppleScript lists them as projects too.
      .filter((t) => t.type === 1 && !t.trashed && t.status === 0)
      .sort(byId)
      .map((p) => toProjectItem(state, p));
    if (!args.area) return { projects };
    const wanted = args.area.toLowerCase();
    return {
      area: args.area,
      projects: projects
        .filter((p) => (p.area || '').toLowerCase() === wanted)
        .map(({ area: _area, ...p }) => p),
    };
  });
}

export function getProjectTodos(args: GetProjectTodosArgs): Promise<GetProjectTodosResult> {
  const label = args.project_name ?? args.id;
  if (!label) throw new Error('Either id or project_name must be provided');
  return read((state) => {
    const project = findProject(state, (args.id ?? args.project_name) as string);
    const todos = projectTodos(state, project.id).map((t) => toTodoItem(state, t));
    return { project: label, id: project.id, todos: filterTodosByStatus(todos, args.status) };
  });
}

// ── Areas, tags ─────────────────────────────────────────────────

/** Open todos sitting directly in the area — project todos belong to their project. */
export function getAreaTodos(args: GetAreaTodosArgs): Promise<GetAreaTodosResult> {
  return read((state) => {
    const area = findArea(state, args.area_name);
    const todos = openTodos(state)
      .filter((t) => t.areaIds.includes(area.id) && t.projectIds.length === 0)
      .sort(byIndex)
      .map((t) => toTodoItem(state, t));
    return { area: args.area_name, todos: filterTodosByStatus(todos, args.status) };
  });
}

/** Reuses an area with exactly this name — see the AppleScript twin. */
export function createArea(args: CreateAreaArgs): Promise<ActionResult> {
  const name = args.name.trim();
  return write((state) => {
    const existing = [...state.areas.values()].find((a) => a.title === name);
    if (existing) {
      return { items: [], result: { message: `Area already exists: ${name}`, id: existing.id } };
    }
    const id = newCloudId();
    return {
      items: [{ uuid: id, t: 0, e: 'Area3', p: { tt: name, ix: 0, tg: [], xx: extension() } }],
      result: { message: `Created area: ${name}`, id },
    };
  });
}

export function listTags(): Promise<ListTagsResult> {
  return read((state) => ({
    tags: [...state.tags.values()].sort((a, b) => a.index - b.index).map((t) => t.title),
  }));
}

export function listAreas(): Promise<ListAreasResult> {
  return read((state) => ({
    areas: [...state.areas.values()].sort((a, b) => a.index - b.index).map((a) => a.title),
  }));
}

// ── Moves ───────────────────────────────────────────────────────

const DESTINATION_LABEL: Record<string, string> = {
  ...LIST_LABEL,
  evening: 'This Evening',
  upcoming: 'Upcoming (set activation date to tomorrow)',
};

export async function moveTodo(args: MoveTodoArgs): Promise<ActionResult> {
  if (args.ids?.length) return runBatch(args.ids, args, moveTodo, 'Moved');
  const label = todoLabel(args);
  return editTodo(
    args,
    () => {
      if (args.destination === 'upcoming') {
        const tomorrow = addDays(today(), 1);
        return { st: 2, sr: tomorrow, tir: tomorrow, sb: 0 };
      }
      const schedule = parseWhen(args.destination);
      // The Inbox holds loose todos only.
      return args.destination === 'inbox' ? { ...schedule, pr: [], agr: [], ar: [] } : schedule;
    },
    () => `Moved todo ${label} to ${DESTINATION_LABEL[args.destination]}`,
  );
}

export async function moveTodoToProject(args: MoveTodoToProjectArgs): Promise<ActionResult> {
  if (args.ids?.length) return runBatch(args.ids, args, moveTodoToProject, 'Moved');
  return editTodo(
    args,
    (state, t) => ({
      pr: [findProject(state, args.project_name).id],
      agr: [],
      ar: [],
      ...leaveInbox(t),
    }),
    () => `Moved todo ${todoLabel(args)} to project "${args.project_name}"`,
  );
}

export async function moveTodoToArea(args: MoveTodoToAreaArgs): Promise<ActionResult> {
  if (args.ids?.length) return runBatch(args.ids, args, moveTodoToArea, 'Moved');
  return editTodo(
    args,
    (state, t) => ({ ar: [findArea(state, args.area_name).id], pr: [], agr: [], ...leaveInbox(t) }),
    () => `Moved todo ${todoLabel(args)} to area "${args.area_name}"`,
  );
}

export function moveProjectToArea(args: MoveProjectToAreaArgs): Promise<ActionResult> {
  return write((state) => {
    const project = findProject(state, args.project_name);
    const area = findArea(state, args.area_name);
    return {
      items: [task(project.id, 1, { ar: [area.id], md: now() })],
      result: {
        message: `Moved project "${args.project_name}" to area "${args.area_name}"`,
        id: project.id,
      },
    };
  });
}

export async function removeTodoFromProject(
  args: RemoveTodoFromProjectArgs,
): Promise<ActionResult> {
  if (args.ids?.length) return runBatch(args.ids, args, removeTodoFromProject, 'Detached');
  return editTodo(
    args,
    () => ({ pr: [], agr: [] }),
    () => `Removed todo ${todoLabel(args)} from its project`,
  );
}

export function removeProjectFromArea(args: RemoveProjectFromAreaArgs): Promise<ActionResult> {
  return write((state) => {
    const project = findProject(state, args.project_name);
    return {
      items: [task(project.id, 1, { ar: [], md: now() })],
      result: { message: `Removed project "${args.project_name}" from its area`, id: project.id },
    };
  });
}
