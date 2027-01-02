import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';

// api.test.ts swaps modules for mocks; the cloud backend must run on the real ones.
mock.restore();

import { backendName, cloudOps } from '../src/api/backend.js';
import { listTags as apiListTags } from '../src/api/list-ops.js';
import { cachePath, memoryStore } from '../src/cloud/cache.js';
import { type RawItem, ThingsCloudClient } from '../src/cloud/client.js';
import { dayStamp, formatDay, parseDay, parseWhen, today } from '../src/cloud/dates.js';
import { isCloudId, legacyCloudId, newCloudId } from '../src/cloud/ids.js';
import * as ops from '../src/cloud/ops.js';
import { CloudSession, setCloudSession } from '../src/cloud/session.js';
import { CloudState } from '../src/cloud/state.js';

// ── A Things Cloud in memory ────────────────────────────────────

interface FakeCloud {
  log: Array<Record<string, { t: number; e: string; p: unknown }>>;
  fetch: typeof fetch;
  requests: string[];
  /** Commits another device lands right before our next commit → our commit gets 409. */
  foreignBeforeNextCommit: RawItem[] | null;
  /** The next commit lands but the answer is garbage. */
  garbleNextCommit: boolean;
  pageSize: number;
}

const EMAIL = 'me@example.com';
const PASSWORD = 'secret';
const KEY = 'history-1';

function fakeCloud(seed: RawItem[][] = []): FakeCloud {
  const cloud: FakeCloud = {
    log: seed.map(toEntry),
    requests: [],
    foreignBeforeNextCommit: null,
    garbleNextCommit: false,
    pageSize: 1000,
    fetch: (async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = init?.method ?? 'GET';
      cloud.requests.push(`${method} ${url.pathname}${url.search}`);
      const headers = new Headers(init?.headers);
      const json = (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), {
          status,
          headers: { 'content-type': 'application/json' },
        });

      if (url.pathname === `/version/1/account/${encodeURIComponent(EMAIL)}`) {
        if (headers.get('Authorization') !== `Password ${PASSWORD}`) return json({}, 401);
        return json({ 'history-key': KEY, email: EMAIL });
      }
      if (url.pathname === `/version/1/history/${KEY}/items`) {
        const start = Number(url.searchParams.get('start-index'));
        return json({
          items: cloud.log.slice(start, start + cloud.pageSize),
          'current-item-index': cloud.log.length,
          schema: 301,
        });
      }
      if (url.pathname === `/version/1/history/${KEY}/commit` && method === 'POST') {
        if (cloud.foreignBeforeNextCommit) {
          cloud.log.push(toEntry(cloud.foreignBeforeNextCommit));
          cloud.foreignBeforeNextCommit = null;
        }
        const ancestor = Number(url.searchParams.get('ancestor-index'));
        if (ancestor !== cloud.log.length) return json({}, 409);
        cloud.log.push(JSON.parse(String(init?.body)));
        if (cloud.garbleNextCommit) {
          cloud.garbleNextCommit = false;
          return new Response('<html>gateway</html>', { status: 200 });
        }
        return json({ 'server-head-index': cloud.log.length });
      }
      return json({}, 404);
    }) as typeof fetch,
  };
  return cloud;
}

function toEntry(items: RawItem[]) {
  return Object.fromEntries(items.map((i) => [i.uuid, { t: i.t, e: i.e, p: i.p }]));
}

function sessionFor(cloud: FakeCloud, store = memoryStore(), freshMs = 0) {
  const client = new ThingsCloudClient(EMAIL, PASSWORD, {
    endpoint: 'https://cloud.test',
    fetch: cloud.fetch,
    minIntervalMs: 0,
  });
  return new CloudSession(client, store, freshMs);
}

/** Every event ever committed, flattened — what the assertions look at. */
function committed(cloud: FakeCloud, from = 0): RawItem[] {
  return cloud.log
    .slice(from)
    .flatMap((entry) =>
      Object.entries(entry).map(([uuid, v]) => ({ uuid, t: v.t, e: v.e, p: v.p as RawItem['p'] })),
    );
}

// ── Seed account ────────────────────────────────────────────────

const T = today();
const ids = {
  work: newCloudId(),
  home: newCloudId(),
  project: newCloudId(),
  heading: newCloudId(),
  urgent: newCloudId(),
  inbox: newCloudId(),
  today: newCloudId(),
  evening: newCloudId(),
  anytime: newCloudId(),
  upcoming: newCloudId(),
  someday: newCloudId(),
  done: newCloudId(),
  trashed: newCloudId(),
  inProject: newCloudId(),
  underHeading: newCloudId(),
  inArea: newCloudId(),
  checklist: newCloudId(),
};

const todo = (uuid: string, p: Record<string, unknown>): RawItem => ({
  uuid,
  t: 0,
  e: 'Task6',
  p: { tp: 0, ss: 0, tr: false, st: 1, ix: 10, ...p },
});

function seed(): RawItem[][] {
  return [
    [
      { uuid: ids.work, t: 0, e: 'Area3', p: { tt: 'Work', ix: 1 } },
      { uuid: ids.home, t: 0, e: 'Area3', p: { tt: 'Home', ix: 2 } },
      { uuid: ids.urgent, t: 0, e: 'Tag4', p: { tt: 'urgent', ix: 1 } },
    ],
    [
      todo(ids.project, { tp: 1, tt: 'Launch', ar: [ids.work], nt: { _t: 'tx', t: 1, v: 'big' } }),
      todo(ids.heading, { tp: 2, tt: 'Phase 1', pr: [ids.project] }),
    ],
    [
      todo(ids.inbox, { tt: 'Inbox thing', st: 0, ix: 1 }),
      todo(ids.today, { tt: 'Today thing', sr: T, tir: T, tg: [ids.urgent], dd: T + 86_400 * 3 }),
      todo(ids.evening, { tt: 'Evening thing', sr: T, tir: T, sb: 1 }),
      todo(ids.anytime, { tt: 'Anytime thing', ix: 2 }),
      todo(ids.upcoming, { tt: 'Upcoming thing', st: 2, sr: T + 86_400 * 5 }),
      todo(ids.someday, { tt: 'Someday thing', st: 2 }),
      todo(ids.done, { tt: 'Done thing', ss: 3, sp: Date.now() / 1000 }),
      todo(ids.trashed, { tt: 'Trashed thing', tr: true }),
      todo(ids.inProject, { tt: 'Write docs', pr: [ids.project], ix: 3 }),
      todo(ids.underHeading, { tt: 'Under heading', agr: [ids.heading], ix: 4 }),
      todo(ids.inArea, { tt: 'Area thing', ar: [ids.work], ix: 5 }),
    ],
    [
      {
        uuid: ids.checklist,
        t: 0,
        e: 'ChecklistItem3',
        p: { tt: 'step', ss: 0, ix: 0, ts: [ids.anytime] },
      },
    ],
  ];
}

let cloud: FakeCloud;

beforeEach(() => {
  cloud = fakeCloud(seed());
  setCloudSession(sessionFor(cloud));
});

afterEach(() => {
  setCloudSession(null);
});

// ── Pure parts ──────────────────────────────────────────────────

describe('cloud ids', () => {
  test('a new id is 16 bytes of Base58', () => {
    const id = newCloudId();
    expect(isCloudId(id)).toBe(true);
    expect(newCloudId()).not.toBe(id);
  });

  test('rejects strings that are not 16-byte Base58', () => {
    expect(isCloudId('')).toBe(false);
    expect(isCloudId('0OIl')).toBe(false);
    expect(isCloudId('abc')).toBe(false);
  });

  test('legacy UUID ids map to a stable Base58 id, new ids pass through', () => {
    const legacy = '9F2C3A1B-1111-4222-8333-944455556666';
    expect(isCloudId(legacyCloudId(legacy))).toBe(true);
    expect(legacyCloudId(legacy)).toBe(legacyCloudId(legacy));
    expect(legacyCloudId(`${legacy}-20260101`)).not.toBe(legacyCloudId(legacy));
    const fresh = newCloudId();
    expect(legacyCloudId(fresh)).toBe(fresh);
  });
});

describe('cloud dates', () => {
  const now = new Date(2026, 5, 15, 10, 0); // 15 June 2026, local

  test('a day is UTC midnight of the calendar day', () => {
    expect(today(now)).toBe(dayStamp(2026, 6, 15));
    expect(formatDay(dayStamp(2026, 6, 15))).toBe('2026-06-15');
    expect(parseDay('2026-02-30')).toBeNull();
    expect(parseDay('15.06.2026')).toBeNull();
  });

  test('when → st/sr/tir/sb/ato', () => {
    const d = dayStamp(2026, 6, 15);
    expect(parseWhen('today', now)).toEqual({ st: 1, sr: d, tir: d, sb: 0, ato: null });
    expect(parseWhen('evening', now)).toEqual({ st: 1, sr: d, tir: d, sb: 1, ato: null });
    expect(parseWhen('tomorrow', now).st).toBe(2);
    expect(parseWhen('anytime', now)).toEqual({ st: 1, sr: null, tir: null, sb: 0, ato: null });
    expect(parseWhen('none', now)).toEqual(parseWhen('anytime', now));
    expect(parseWhen('someday', now)).toEqual({ st: 2, sr: null, tir: null, sb: 0, ato: null });
    expect(parseWhen('2026-07-01', now).st).toBe(2);
    expect(parseWhen('2026-06-01', now).st).toBe(1);
  });

  test('a time in when is a reminder', () => {
    expect(parseWhen('today@14:30', now).ato).toBe(14 * 3600 + 30 * 60);
    expect(parseWhen('2026-09-12@11:00', now).sr).toBe(dayStamp(2026, 9, 12));
  });

  test('rejects nonsense', () => {
    expect(() => parseWhen('next week', now)).toThrow('Invalid when');
    expect(() => parseWhen('2026-02-30@10:00', now)).toThrow('calendar day');
  });
});

describe('cloud state', () => {
  test('replays create, modify and delete', () => {
    const s = new CloudState();
    const id = newCloudId();
    s.apply([{ uuid: id, t: 0, e: 'Task6', p: { tt: 'a', ss: 0 } }]);
    s.apply([{ uuid: id, t: 1, e: 'Task6', p: { tt: 'b', ss: 3, dd: 100 } }]);
    expect(s.tasks.get(id)).toMatchObject({ title: 'b', status: 3, deadline: 100 });
    s.apply([{ uuid: id, t: 1, e: 'Task6', p: { dd: null } }]);
    expect(s.tasks.get(id)?.deadline).toBeNull();
    s.apply([{ uuid: id, t: 2, e: 'Task6', p: {} }]);
    expect(s.tasks.has(id)).toBe(false);
  });

  test('applies note patches against the previous text', () => {
    const s = new CloudState();
    const id = newCloudId();
    s.apply([{ uuid: id, t: 0, e: 'Task6', p: { nt: { _t: 'tx', t: 1, v: 'hello world' } } }]);
    s.apply([
      {
        uuid: id,
        t: 1,
        e: 'Task6',
        p: { nt: { _t: 'tx', t: 2, ps: [{ p: 6, l: 5, r: 'there' }] } },
      },
    ]);
    expect(s.tasks.get(id)?.notes).toBe('hello there');
  });

  test('a tombstone removes whatever it names', () => {
    const s = new CloudState();
    const id = newCloudId();
    s.apply([{ uuid: id, t: 0, e: 'Area3', p: { tt: 'x' } }]);
    s.apply([{ uuid: newCloudId(), t: 0, e: 'Tombstone2', p: { dloid: id } }]);
    expect(s.areas.size).toBe(0);
  });

  test('ignores settings and the Mail to Things queue, refuses unknown kinds whole', () => {
    const s = new CloudState();
    s.apply([{ uuid: 'x', t: 0, e: 'Settings5', p: {} }]);
    s.apply([{ uuid: 'y', t: 0, e: 'Command', p: {} }]);
    const id = newCloudId();
    expect(() =>
      s.apply([
        { uuid: id, t: 0, e: 'Task6', p: { tt: 'a' } },
        { uuid: 'z', t: 0, e: 'Task99', p: {} },
      ]),
    ).toThrow('unknown record kind "Task99"');
    expect(s.tasks.size).toBe(0);
  });

  test('legacy records are keyed by their hashed id', () => {
    const s = new CloudState();
    const legacy = '9F2C3A1B-1111-4222-8333-944455556666';
    s.apply([{ uuid: legacy, t: 0, e: 'Task3', p: { tt: 'old' } }]);
    expect(s.tasks.get(legacyCloudId(legacy))?.title).toBe('old');
  });
});

describe('cloud client', () => {
  test('a wrong password says so', async () => {
    const client = new ThingsCloudClient(EMAIL, 'nope', {
      endpoint: 'https://cloud.test',
      fetch: fakeCloud().fetch,
      minIntervalMs: 0,
    });
    await expect(client.verify()).rejects.toThrow('wrong Things Cloud email or password');
  });

  test('an unknown email says so — the real server answers 404, not 401', async () => {
    const client = new ThingsCloudClient('nobody@example.com', PASSWORD, {
      endpoint: 'https://cloud.test',
      fetch: fakeCloud().fetch,
      minIntervalMs: 0,
    });
    await expect(client.verify()).rejects.toThrow('no Things Cloud account for nobody@example.com');
  });

  test('refuses a log schema newer than it understands', async () => {
    const client = new ThingsCloudClient(EMAIL, PASSWORD, {
      endpoint: 'https://cloud.test',
      minIntervalMs: 0,
      fetch: (async () =>
        new Response(
          JSON.stringify({ items: [], 'current-item-index': 0, schema: 999 }),
        )) as unknown as typeof fetch,
    });
    await expect(client.items(KEY, 0)).rejects.toThrow('newer than this version understands');
  });
});

describe('backend selection', () => {
  test('macOS defaults to AppleScript, everything else to the cloud', () => {
    expect(backendName({}, 'darwin')).toBe('applescript');
    expect(backendName({}, 'linux')).toBe('cloud');
    expect(backendName({ AWESOME_THINGS_BACKEND: 'Cloud' }, 'darwin')).toBe('cloud');
    expect(backendName({ AWESOME_THINGS_BACKEND: 'applescript' }, 'linux')).toBe('applescript');
    expect(() => backendName({ AWESOME_THINGS_BACKEND: 'sql' }, 'darwin')).toThrow('Unknown');
  });

  test('the public api routes to the cloud when it is selected', async () => {
    const before = process.env.AWESOME_THINGS_BACKEND;
    process.env.AWESOME_THINGS_BACKEND = 'cloud';
    try {
      expect(await cloudOps()).not.toBeNull();
      expect(await apiListTags()).toEqual({ tags: ['urgent'] });
    } finally {
      if (before === undefined) delete process.env.AWESOME_THINGS_BACKEND;
      else process.env.AWESOME_THINGS_BACKEND = before;
    }
  });

  test('the cache file lives under XDG_DATA_HOME, keyed by the email', () => {
    const path = cachePath('Me@Example.com', { XDG_DATA_HOME: '/data' }, '/home/u');
    expect(path).toStartWith('/data/awesome-things/cloud/');
    expect(path).toBe(cachePath('me@example.com', { XDG_DATA_HOME: '/data' }, '/home/u'));
    expect(cachePath('x', { AWESOME_THINGS_CLOUD_CACHE: '/tmp/c.json' })).toBe('/tmp/c.json');
  });
});

// ── Reads ───────────────────────────────────────────────────────

describe('cloud reads', () => {
  const names = (r: { todos: Array<{ name: string }> }) => r.todos.map((t) => t.name);

  test('lists hold what AppleScript returns — checked against a real account', async () => {
    const day = 86_400;
    const p2 = newCloudId();
    const repeating = newCloudId();
    const repeatingProject = newCloudId();
    const extra: RawItem[] = [
      todo(p2, { tp: 1, tt: 'Dormant', st: 2, ar: [ids.home] }),
      todo(newCloudId(), { tt: 'In dormant project', pr: [p2] }),
      todo(newCloudId(), { tt: 'Someday in a project', st: 2, pr: [ids.project] }),
      todo(repeating, { tt: 'Monthly review', rr: { tp: 1 }, tir: T + day * 10 }),
      todo(newCloudId(), { tt: 'Paused repeat', rr: { tp: 1 }, tir: null }),
      todo(repeatingProject, { tp: 1, tt: 'Filters', st: 2, rr: { tp: 1 }, tir: T + day * 20 }),
      todo(newCloudId(), { tt: '', ix: 7 }),
      // Today: no area first, then areas, inside one its own todos before its projects;
      // inside a group what came to Today last goes first.
      todo(newCloudId(), { tt: 'Area today old', ar: [ids.work], sr: T - day, tir: T - day }),
      todo(newCloudId(), { tt: 'Area today new', ar: [ids.work], sr: T, tir: T }),
      todo(newCloudId(), { tt: 'Home today', ar: [ids.home], sr: T, tir: T }),
      todo(newCloudId(), { tt: 'Project today', pr: [ids.project], sr: T, tir: T }),
    ];
    cloud = fakeCloud([...seed(), extra]);
    setCloudSession(sessionFor(cloud));

    expect(names(await ops.listTodos({ list: 'someday' }))).toEqual(['Someday thing', 'Dormant']);
    expect(names(await ops.listTodos({ list: 'upcoming' }))).toEqual([
      'Upcoming thing',
      'Monthly review',
      'Filters',
    ]);
    expect(names(await ops.listTodos({ list: 'today' }))).toEqual([
      'Today thing',
      'Area today new',
      'Area today old',
      'Project today',
      'Home today',
      'Evening thing',
    ]);
    const anytime = names(await ops.listTodos({ list: 'anytime' }));
    expect(anytime).toContain('');
    for (const nowhere of ['In dormant project', 'Someday in a project', 'Paused repeat']) {
      expect(anytime).not.toContain(nowhere);
    }
    expect(anytime).not.toContain('Dormant');

    const projects = (await ops.listProjects({})).projects.map((p) => p.id);
    expect(projects).toContain(repeatingProject);
    expect(projects).toEqual([...projects].sort());
  });

  test('lists sort todos the way Things does', async () => {
    expect(names(await ops.listTodos({ list: 'inbox' }))).toEqual(['Inbox thing']);
    expect(names(await ops.listTodos({ list: 'today' }))).toEqual(['Today thing', 'Evening thing']);
    expect(names(await ops.listTodos({ list: 'upcoming' }))).toEqual(['Upcoming thing']);
    expect(names(await ops.listTodos({ list: 'someday' }))).toEqual(['Someday thing']);
    expect(names(await ops.listTodos({ list: 'logbook' }))).toEqual(['Done thing']);
    // Closed todos say when, so `watch` can keep the fresh ones; open ones carry no field at all.
    const [done] = (await ops.listTodos({ list: 'logbook' })).todos;
    expect(Math.abs(Date.now() - Date.parse(done?.completedAt ?? ''))).toBeLessThan(60_000);
    for (const t of (await ops.listTodos({ list: 'today' })).todos) {
      expect('completedAt' in t).toBe(false);
    }
    const anytime = names(await ops.listTodos({ list: 'anytime' }));
    expect(anytime).toContain('Anytime thing');
    expect(anytime).toContain('Today thing');
    expect(anytime).toContain('Write docs');
    expect(anytime).not.toContain('Trashed thing');
    expect(anytime).not.toContain('Launch');
  });

  test('a todo carries status, deadline, tags and project like the AppleScript output', async () => {
    const { todos } = await ops.listTodos({ list: 'today' });
    expect(todos[0]).toEqual({
      id: ids.today,
      name: 'Today thing',
      status: 'open',
      notes: '',
      dueDate: formatDay(T + 86_400 * 3),
      tags: 'urgent',
      project: '',
      when: formatDay(T),
    });
    const upcoming = (await ops.listTodos({ list: 'upcoming' })).todos[0]!;
    expect(upcoming.when! > formatDay(T)).toBe(true);
    const inbox = (await ops.listTodos({ list: 'inbox' })).todos[0]!;
    expect(inbox.when).toBe('');
  });

  test('Someday and This Evening are said on the todo, only where they are true', async () => {
    const inside = newCloudId();
    const dropped = newCloudId();
    cloud = fakeCloud([
      ...seed(),
      [
        todo(inside, { tt: 'Put off', st: 2, pr: [ids.project] }),
        todo(dropped, { tt: 'Dropped', st: 2, ss: 2, sp: T, pr: [ids.project] }),
      ],
    ]);
    setCloudSession(sessionFor(cloud));
    // In a project it is in no list at all, so nothing else would tell it from an open one.
    const { todos } = await ops.getProjectTodos({ id: ids.project });
    expect(todos.filter((t) => t.someday).map((t) => t.id)).toEqual([inside]);
    expect((await ops.getTodo({ id: inside })).todo).toMatchObject({ someday: true, when: '' });
    expect((await ops.listTodos({ list: 'someday' })).todos[0]?.someday).toBe(true);
    const upcoming = (await ops.listTodos({ list: 'upcoming' })).todos[0]!;
    expect('someday' in upcoming).toBe(false);
    const today = (await ops.listTodos({ list: 'today' })).todos;
    expect(today.map((t) => t.evening)).toEqual([undefined, true]);
  });

  test('get_todo reports the area inherited from the project and 404s on unknown ids', async () => {
    const { todo: t } = await ops.getTodo({ id: ids.underHeading });
    expect(t.project).toBe('Launch');
    expect(t.area).toBe('Work');
    await expect(ops.getTodo({ id: 'nope' })).rejects.toThrow('Todo not found');
  });

  test('search is case-insensitive and names the list', async () => {
    const { results } = await ops.searchTodos({ query: 'THING' });
    const today = results.find((r) => r.id === ids.today);
    expect(today?.list).toBe('Today');
    expect(results.find((r) => r.id === ids.done)).toBeUndefined();
  });

  test('projects, project todos (headings included), area todos, tags, areas', async () => {
    expect((await ops.listProjects({})).projects).toEqual([
      { id: ids.project, name: 'Launch', status: 'open', notes: 'big', area: 'Work', tags: '' },
    ]);
    expect((await ops.listProjects({ area: 'home' })).projects).toEqual([]);
    expect(names(await ops.getProjectTodos({ project_name: 'launch' }))).toEqual([
      'Write docs',
      'Under heading',
    ]);
    expect(names(await ops.getAreaTodos({ area_name: 'Work' }))).toEqual(['Area thing']);
    expect(await ops.listTags()).toEqual({ tags: ['urgent'] });
    expect(await ops.listAreas()).toEqual({ areas: ['Work', 'Home'] });
  });

  test('unknown and ambiguous names are errors, not guesses', async () => {
    await expect(ops.getProjectTodos({ project_name: 'Nope' })).rejects.toThrow('not found');
    await ops.createProject({ name: 'Launch' });
    await expect(ops.getProjectTodos({ project_name: 'Launch' })).rejects.toThrow(
      '2 projects match "Launch"',
    );
  });
});

// ── Writes ──────────────────────────────────────────────────────

describe('cloud writes', () => {
  test('create_todo commits one Task6 with tags, checklist and project in one go', async () => {
    const before = cloud.log.length;
    const res = await ops.createTodo({
      name: 'New one',
      notes: 'n',
      project: 'Launch',
      tags: ['urgent', 'fresh'],
      checklist: ['a', 'b'],
      when: 'evening',
      due_date: '2026-12-31',
    });
    expect(res.message).toBe('Created todo: New one in project "Launch"');
    expect(cloud.log.length).toBe(before + 1);

    const items = committed(cloud, before);
    const created = items.find((i) => i.uuid === res.id);
    expect(created?.p).toMatchObject({
      tp: 0,
      tt: 'New one',
      pr: [ids.project],
      st: 1,
      sb: 1,
      dd: dayStamp(2026, 12, 31),
      md: null,
    });
    const freshTag = items.find((i) => i.e === 'Tag4');
    expect(freshTag?.p).toMatchObject({ tt: 'fresh' });
    expect((created?.p as { tg: string[] }).tg).toEqual([ids.urgent, freshTag?.uuid as string]);
    expect(items.filter((i) => i.e === 'ChecklistItem3').map((i) => i.p?.tt)).toEqual(['a', 'b']);

    const { todo: t } = await ops.getTodo({ id: res.id as string });
    expect(t).toMatchObject({
      name: 'New one',
      notes: 'n',
      project: 'Launch',
      tags: 'urgent, fresh',
    });
  });

  test('a plain create_todo lands in the Inbox, an area one in Anytime', async () => {
    const a = await ops.createTodo({ name: 'Loose' });
    const b = await ops.createTodo({ name: 'Filed', area: 'Home' });
    expect(committed(cloud).find((i) => i.uuid === a.id)?.p).toMatchObject({ st: 0, ar: [] });
    expect(committed(cloud).find((i) => i.uuid === b.id)?.p).toMatchObject({
      st: 1,
      ar: [ids.home],
    });
  });

  test('complete, cancel and delete map to ss=3, ss=2 and the Trash', async () => {
    await ops.completeTodo({ name: 'Inbox thing' });
    await ops.cancelTodo({ id: ids.someday });
    await ops.deleteTodo({ id: ids.anytime });
    const last = committed(cloud).slice(-3);
    expect(last[0]?.p).toMatchObject({ ss: 3 });
    expect(last[1]?.p).toMatchObject({ ss: 2 });
    expect(last[2]?.p).toMatchObject({ tr: true });
    expect((await ops.listTodos({ list: 'logbook' })).todos.map((t) => t.status).sort()).toEqual([
      'canceled',
      'completed',
      'completed',
    ]);
  });

  test('batches report per-id failures instead of aborting', async () => {
    const res = await ops.deleteTodo({ ids: [ids.inbox, 'missing', ids.someday] });
    expect(res.message).toBe('Deleted 2 of 3 todos (1 failed)');
    expect(res.ids).toEqual([ids.inbox, ids.someday]);
  });

  test('update_todo sets a reminder and replaces the checklist natively', async () => {
    const before = cloud.log.length;
    await ops.updateTodo({ id: ids.anytime, new_when: 'today@09:15', new_checklist: ['x'] });
    const items = committed(cloud, before);
    expect(items.find((i) => i.uuid === ids.checklist)).toMatchObject({ t: 2 });
    expect(items.find((i) => i.e === 'ChecklistItem3' && i.t === 0)?.p).toMatchObject({ tt: 'x' });
    expect(items.find((i) => i.uuid === ids.anytime)?.p).toMatchObject({
      st: 1,
      sr: T,
      ato: 9 * 3600 + 15 * 60,
    });
    expect((await ops.updateTodo({ id: ids.anytime })).message).toBe(
      `No updates specified for todo: id:${ids.anytime}`,
    );
  });

  test('moves rewrite schedule and containers', async () => {
    await ops.moveTodo({ id: ids.inProject, destination: 'inbox' });
    expect(committed(cloud).at(-1)?.p).toMatchObject({ st: 0, pr: [], ar: [] });
    await ops.moveTodoToArea({ id: ids.inbox, area_name: 'Home' });
    expect(committed(cloud).at(-1)?.p).toMatchObject({ ar: [ids.home], pr: [], st: 1 });
    await ops.moveTodoToProject({ id: ids.someday, project_name: 'Launch' });
    expect(committed(cloud).at(-1)?.p).toMatchObject({ pr: [ids.project], ar: [] });
    await ops.moveProjectToArea({ project_name: 'Launch', area_name: 'Home' });
    expect(committed(cloud).at(-1)?.p).toMatchObject({ ar: [ids.home] });
    await ops.removeProjectFromArea({ project_name: 'Launch' });
    expect(committed(cloud).at(-1)?.p).toMatchObject({ ar: [] });
  });

  test('create_project writes the project and its todos as one commit', async () => {
    const before = cloud.log.length;
    const res = await ops.createProject({
      name: 'Trip',
      area: 'Home',
      todos: ['Book', { name: 'Pack', when: 'someday', checklist: ['socks'] }],
    });
    expect(cloud.log.length).toBe(before + 1);
    expect(res.ids).toHaveLength(2);
    const todos = (await ops.getProjectTodos({ id: res.id as string })).todos;
    expect(todos.map((t) => t.name)).toEqual(['Book', 'Pack']);
  });

  test('create_area reuses an area with the exact name', async () => {
    const before = cloud.log.length;
    expect(await ops.createArea({ name: 'Work' })).toEqual({
      message: 'Area already exists: Work',
      id: ids.work,
    });
    expect(cloud.log.length).toBe(before);
    expect((await ops.createArea({ name: 'work' })).message).toBe('Created area: work');
  });

  test('update_project and delete_project resolve the project by name', async () => {
    await ops.updateProject({ project_name: 'Launch', new_name: 'Liftoff', new_area: 'none' });
    expect(committed(cloud).at(-1)?.p).toMatchObject({ tt: 'Liftoff', ar: [] });
    await ops.deleteProject({ project_name: 'Liftoff' });
    expect(committed(cloud).at(-1)?.p).toMatchObject({ tr: true });
    // Its todos vanish from the lists with it.
    expect((await ops.listTodos({ list: 'anytime' })).todos.map((t) => t.name)).not.toContain(
      'Write docs',
    );
  });
});

// ── Sync behaviour ──────────────────────────────────────────────

describe('cloud sync', () => {
  test('a 409 re-syncs and re-bases the write on what the other device did', async () => {
    const foreign = newCloudId();
    cloud.foreignBeforeNextCommit = [
      { uuid: foreign, t: 0, e: 'Task6', p: { tp: 0, tt: 'From the phone', st: 0, ss: 0 } },
    ];
    const res = await ops.createTodo({ name: 'Mine' });
    expect(res.id).toBeDefined();
    const inbox = (await ops.listTodos({ list: 'inbox' })).todos.map((t) => t.name);
    expect(inbox).toContain('From the phone');
    expect(inbox).toContain('Mine');
    expect(cloud.requests.filter((r) => r.startsWith('POST'))).toHaveLength(2);
  });

  test('an unreadable commit answer is reconciled from the log, not resent', async () => {
    cloud.garbleNextCommit = true;
    const before = cloud.log.length;
    const res = await ops.createTodo({ name: 'Once' });
    expect(res.message).toBe('Created todo: Once');
    expect(cloud.log.length).toBe(before + 1);
    expect(cloud.requests.filter((r) => r.startsWith('POST'))).toHaveLength(1);
  });

  test('pages through a long log and resumes from the cache', async () => {
    cloud.pageSize = 1;
    const store = memoryStore();
    setCloudSession(sessionFor(cloud, store));
    expect((await ops.listTags()).tags).toEqual(['urgent']);
    expect(store.load()?.index).toBe(cloud.log.length);

    cloud.requests.length = 0;
    setCloudSession(sessionFor(cloud, store));
    await ops.listAreas();
    const pulls = cloud.requests.filter((r) => r.includes('/items'));
    expect(pulls).toEqual([`GET /version/1/history/${KEY}/items?start-index=${cloud.log.length}`]);
  });

  test('a fresh state is reused for a burst of reads', async () => {
    setCloudSession(sessionFor(cloud, memoryStore(), 60_000));
    await ops.listTags();
    await ops.listAreas();
    await ops.listProjects({});
    expect(cloud.requests.filter((r) => r.includes('/items'))).toHaveLength(1);
  });
});
