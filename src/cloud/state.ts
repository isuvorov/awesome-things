import { CloudError, type RawItem } from './client.js';
import { isCloudId, legacyCloudId } from './ids.js';

/**
 * The account as the event log describes it after replaying every event. Field names on the
 * wire are two-letter abbreviations; this is the readable shape the rest of `cloud/` works with.
 * Dates are Unix seconds. Day-precision dates (`scheduled`, `deadline`, `todayRef`) are UTC
 * midnight of the calendar day the user picked — not an instant.
 */
export interface CloudTask {
  id: string;
  title: string;
  notes: string;
  /** tp: 0 todo · 1 project · 2 heading */
  type: number;
  /** ss: 0 open · 2 canceled · 3 completed */
  status: number;
  /** tr */
  trashed: boolean;
  /** st: 0 Inbox · 1 Anytime/Today · 2 Someday/Upcoming */
  start: number;
  /** sr — the "When" day */
  scheduled: number | null;
  /** tir — the day the todo entered Today; wins over `scheduled` when set */
  todayRef: number | null;
  /** sb: 1 = This Evening */
  evening: number;
  /** dd */
  deadline: number | null;
  /** ato — reminder, seconds after midnight of the "When" day */
  reminder: number | null;
  created: number | null;
  modified: number | null;
  /** sp — completion or cancellation time */
  completed: number | null;
  index: number;
  todayIndex: number;
  areaIds: string[];
  projectIds: string[];
  headingIds: string[];
  tagIds: string[];
  /** rr is set → the hidden template of a repeating todo, never shown as a todo itself */
  repeatTemplate: boolean;
}

export interface CloudArea {
  id: string;
  title: string;
  index: number;
}

export interface CloudTag {
  id: string;
  title: string;
  index: number;
}

export interface CloudChecklistItem {
  id: string;
  title: string;
  status: number;
  index: number;
  taskIds: string[];
}

export interface StateSnapshot {
  tasks: CloudTask[];
  areas: CloudArea[];
  tags: CloudTag[];
  checklist: CloudChecklistItem[];
}

type Kind = 'task' | 'area' | 'tag' | 'checklist' | 'tombstone';

const KINDS: Record<string, Kind> = {
  Task7: 'task',
  Task6: 'task',
  Task4: 'task',
  Task3: 'task',
  Task2: 'task',
  Task: 'task',
  ChecklistItem3: 'checklist',
  ChecklistItem2: 'checklist',
  ChecklistItem: 'checklist',
  Area3: 'area',
  Area2: 'area',
  Area: 'area',
  Tag4: 'tag',
  Tag3: 'tag',
  Tag2: 'tag',
  Tag: 'tag',
  Tombstone2: 'tombstone',
  Tombstone: 'tombstone',
};

/** Kinds from before Things 3.4, whose ids are plain UUID strings. */
const LEGACY = new Set([
  'Task4',
  'Task3',
  'Task2',
  'Task',
  'ChecklistItem2',
  'ChecklistItem',
  'Area2',
  'Area',
  'Tag3',
  'Tag2',
  'Tag',
  'Tombstone',
]);

/**
 * Account settings and the Mail to Things queue (`Command` holds a forwarded email until an app
 * turns it into a todo) carry no list state. Everything else unknown stops the sync: a write
 * built on a misread account is worse than no answer.
 */
function isIgnoredKind(kind: string): boolean {
  return /^Settings\d+$/.test(kind) || kind === 'Command' || kind === 'Command3';
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const has = (p: Record<string, unknown>, k: string) => p[k] !== undefined && p[k] !== null;
const isNull = (p: Record<string, unknown>, k: string) => k in p && p[k] === null;

function ids(v: unknown, legacy: boolean): string[] {
  if (!Array.isArray(v)) return [];
  const list = v.filter((x): x is string => typeof x === 'string');
  return legacy ? list.map(legacyCloudId) : list;
}

/** Notes travel as a full text (`t: 1`) or as character patches against the previous text (`t: 2`). */
function applyNote(current: string, nt: unknown): string {
  if (nt === null) return '';
  if (typeof nt === 'string') return nt;
  if (!nt || typeof nt !== 'object' || Array.isArray(nt)) return current;
  const note = nt as Record<string, unknown>;
  const type = note.t ?? 0;
  if (type === 1) return typeof note.v === 'string' ? note.v : '';
  if (type !== 2 || !Array.isArray(note.ps)) return current;
  let chars = Array.from(current);
  for (const patch of note.ps as Array<Record<string, unknown>>) {
    const pos = Math.min(
      Math.max(Number.isInteger(patch?.p) ? (patch.p as number) : 0, 0),
      chars.length,
    );
    const len = Number.isInteger(patch?.l) ? (patch.l as number) : 0;
    const end = Math.max(pos, Math.min(pos + len, chars.length));
    const repl = typeof patch?.r === 'string' ? patch.r : '';
    chars = [...chars.slice(0, pos), ...Array.from(repl), ...chars.slice(end)];
  }
  return chars.join('');
}

function newTask(id: string): CloudTask {
  return {
    id,
    title: '',
    notes: '',
    type: 0,
    status: 0,
    trashed: false,
    start: 1,
    scheduled: null,
    todayRef: null,
    evening: 0,
    deadline: null,
    reminder: null,
    created: null,
    modified: null,
    completed: null,
    index: 0,
    todayIndex: 0,
    areaIds: [],
    projectIds: [],
    headingIds: [],
    tagIds: [],
    repeatTemplate: false,
  };
}

function applyTask(t: CloudTask, p: Record<string, unknown>, legacy: boolean): void {
  if (typeof p.tt === 'string') t.title = p.tt;
  if ('nt' in p) t.notes = applyNote(t.notes, p.nt);
  if (Number.isInteger(p.tp)) t.type = p.tp as number;
  if (Number.isInteger(p.ss)) t.status = p.ss as number;
  if (typeof p.tr === 'boolean') t.trashed = p.tr;
  if (Number.isInteger(p.st)) t.start = p.st as number;
  if (Number.isInteger(p.sb)) t.evening = p.sb as number;
  if (Number.isInteger(p.ix)) t.index = p.ix as number;
  if (Number.isInteger(p.ti)) t.todayIndex = p.ti as number;
  if (isNum(p.cd)) t.created = p.cd;
  if (has(p, 'ar')) t.areaIds = ids(p.ar, legacy);
  if (has(p, 'pr')) t.projectIds = ids(p.pr, legacy);
  if (has(p, 'agr')) t.headingIds = ids(p.agr, legacy);
  if ('tg' in p) t.tagIds = ids(p.tg, legacy);
  if ('rr' in p) t.repeatTemplate = p.rr !== null && p.rr !== undefined;
  for (const [key, field] of [
    ['sr', 'scheduled'],
    ['tir', 'todayRef'],
    ['dd', 'deadline'],
    ['ato', 'reminder'],
    ['md', 'modified'],
    ['sp', 'completed'],
  ] as const) {
    if (isNum(p[key])) t[field] = p[key];
    else if (isNull(p, key)) t[field] = null;
  }
}

export class CloudState {
  tasks = new Map<string, CloudTask>();
  areas = new Map<string, CloudArea>();
  tags = new Map<string, CloudTag>();
  checklist = new Map<string, CloudChecklistItem>();

  static from(snapshot: StateSnapshot): CloudState {
    const state = new CloudState();
    for (const t of snapshot.tasks) state.tasks.set(t.id, t);
    for (const a of snapshot.areas) state.areas.set(a.id, a);
    for (const t of snapshot.tags) state.tags.set(t.id, t);
    for (const c of snapshot.checklist) state.checklist.set(c.id, c);
    return state;
  }

  snapshot(): StateSnapshot {
    return {
      tasks: [...this.tasks.values()],
      areas: [...this.areas.values()],
      tags: [...this.tags.values()],
      checklist: [...this.checklist.values()],
    };
  }

  /** Checks every event first, then applies them in order — a bad batch leaves the state as it was. */
  apply(items: RawItem[]): void {
    for (const it of items) {
      if (isIgnoredKind(it.e)) continue;
      if (!KINDS[it.e]) {
        throw new CloudError(
          `Things Cloud sent an unknown record kind "${it.e}" — update awesome-things`,
        );
      }
      if (it.t !== 0 && it.t !== 1 && it.t !== 2) {
        throw new CloudError(`Things Cloud record ${it.uuid} has unknown action ${it.t}`);
      }
    }

    for (const it of items) {
      if (isIgnoredKind(it.e)) continue;
      const kind = KINDS[it.e] as Kind;
      const legacy = LEGACY.has(it.e);
      const id = legacy && !isCloudId(it.uuid) ? legacyCloudId(it.uuid) : it.uuid;
      const p = it.p ?? {};

      if (kind === 'tombstone') {
        const target = typeof p.dloid === 'string' ? p.dloid : '';
        const gone = legacy ? legacyCloudId(target) : target;
        this.tasks.delete(gone);
        this.areas.delete(gone);
        this.tags.delete(gone);
        this.checklist.delete(gone);
        continue;
      }

      if (it.t === 2) {
        this.mapFor(kind).delete(id);
        continue;
      }

      if (kind === 'task') {
        const task = this.tasks.get(id) ?? newTask(id);
        applyTask(task, p, legacy);
        this.tasks.set(id, task);
      } else if (kind === 'area') {
        const area = this.areas.get(id) ?? { id, title: '', index: 0 };
        if (typeof p.tt === 'string') area.title = p.tt;
        if (Number.isInteger(p.ix)) area.index = p.ix as number;
        this.areas.set(id, area);
      } else if (kind === 'tag') {
        const tag = this.tags.get(id) ?? { id, title: '', index: 0 };
        if (typeof p.tt === 'string') tag.title = p.tt;
        if (Number.isInteger(p.ix)) tag.index = p.ix as number;
        this.tags.set(id, tag);
      } else {
        const item = this.checklist.get(id) ?? { id, title: '', status: 0, index: 0, taskIds: [] };
        if (typeof p.tt === 'string') item.title = p.tt;
        if (Number.isInteger(p.ss)) item.status = p.ss as number;
        if (Number.isInteger(p.ix)) item.index = p.ix as number;
        if (has(p, 'ts')) item.taskIds = ids(p.ts, legacy);
        this.checklist.set(id, item);
      }
    }
  }

  private mapFor(kind: Exclude<Kind, 'tombstone'>): Map<string, unknown> {
    if (kind === 'task') return this.tasks;
    if (kind === 'area') return this.areas;
    if (kind === 'tag') return this.tags;
    return this.checklist;
  }
}
