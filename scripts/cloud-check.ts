// Read-only check of the cloud backend against the real Things Cloud account — `bun run test:readonly`.
// Reads every list, project, area and tag through the cloud backend; on macOS it reads the same
// through AppleScript and prints what differs. Never writes: only list/get/search ops are called.
// The account comes from .env (Bun loads it) or config.json: AWESOME_THINGS_CLOUD_EMAIL / _PASSWORD.
// `--cloud-only` skips the AppleScript comparison. `--dump` also writes .cloud-check.json (gitignored):
// both sides' lists by id plus every task's raw cloud fields, notes stripped — to debug a difference.
import '../src/settings/autoload.js';
import { getProjectTodos, getTodo, listAreas, listProjects, listTags, listTodos } from '../src/api.js';
import { ThingsCloudClient } from '../src/cloud/client.js';
import { errorMessage } from '../src/server/errors.js';

type Backend = 'cloud' | 'applescript';
type Lists = Record<string, { id: string; name: string }[]>;
interface Snapshot {
  lists: Lists;
  projects: { id: string; name: string; area?: string }[];
  areas: string[];
  tags: string[];
}

const LISTS = ['inbox', 'today', 'anytime', 'upcoming', 'someday'] as const;
const cloudOnly = process.argv.includes('--cloud-only') || process.platform !== 'darwin';
const dumpPath = process.argv.includes('--dump') ? '.cloud-check.json' : null;

/** Every task's fields folded over the whole log, notes left out. */
async function rawTasks(): Promise<Record<string, Record<string, unknown>>> {
  const client = new ThingsCloudClient(
    process.env.AWESOME_THINGS_CLOUD_EMAIL ?? '',
    process.env.AWESOME_THINGS_CLOUD_PASSWORD ?? '',
  );
  const key = await client.verify();
  const tasks: Record<string, Record<string, unknown>> = {};
  for (let index = 0; ; ) {
    const page = await client.items(key, index);
    for (const { uuid, t, e, p } of page.items) {
      if (!e.startsWith('Task')) continue;
      if (t === 2) {
        tasks[uuid] = { deleted: true };
        continue;
      }
      const { nt: _notes, ...fields } = p ?? {};
      // A create on a known id merges, like CloudState.apply does.
      tasks[uuid] = { ...tasks[uuid], ...fields, e };
    }
    const stalled = page.next === index;
    index = page.next;
    if (stalled || index >= page.current) break;
  }
  return tasks;
}

const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;
const red = (s: string) => `\x1b[31m${s}\x1b[0m`;
const green = (s: string) => `\x1b[32m${s}\x1b[0m`;

function use(backend: Backend): void {
  process.env.AWESOME_THINGS_BACKEND = backend;
}

async function timed<T>(label: string, fn: () => Promise<T>): Promise<T> {
  const started = performance.now();
  const result = await fn();
  console.log(`  ${label.padEnd(22)} ${dim(`${Math.round(performance.now() - started)} ms`)}`);
  return result;
}

async function snapshot(backend: Backend): Promise<Snapshot> {
  use(backend);
  const lists: Lists = {};
  for (const list of LISTS) {
    const { todos } = await timed(`list ${list}`, () => listTodos({ list, status: 'open' }));
    lists[list] = todos.map(({ id, name }) => ({ id, name }));
  }
  const { projects } = await timed('projects', () => listProjects({}));
  const { areas } = await timed('areas', () => listAreas());
  const { tags } = await timed('tags', () => listTags());
  return {
    lists,
    projects: projects.map(({ id, name, area }) => ({ id, name, area })),
    areas,
    tags,
  };
}

/** Prints what one side has and the other lacks; returns the number of differences. */
function diffNames(label: string, cloud: string[], apple: string[]): number {
  const onlyCloud = cloud.filter((x) => !apple.includes(x));
  const onlyApple = apple.filter((x) => !cloud.includes(x));
  const sameSet = onlyCloud.length === 0 && onlyApple.length === 0;
  const sameOrder = sameSet && cloud.every((x, i) => apple[i] === x);
  if (sameOrder) {
    console.log(`  ${green('✓')} ${label} ${dim(`(${cloud.length})`)}`);
    return 0;
  }
  if (sameSet) {
    console.log(`  ${red('≠')} ${label}: same items, different order`);
    const at = cloud.findIndex((x, i) => apple[i] !== x);
    console.log(dim(`      #${at + 1}: cloud "${cloud[at]}" · applescript "${apple[at]}"`));
    return 1;
  }
  console.log(`  ${red('✗')} ${label}: cloud ${cloud.length}, applescript ${apple.length}`);
  for (const x of onlyCloud.slice(0, 10)) console.log(`      only in cloud:       ${x}`);
  for (const x of onlyApple.slice(0, 10)) console.log(`      only in applescript: ${x}`);
  return onlyCloud.length + onlyApple.length;
}

function compare(cloud: Snapshot, apple: Snapshot): number {
  let differences = 0;
  for (const list of LISTS) {
    const names = (s: Snapshot) => s.lists[list]!.map((t) => t.name);
    differences += diffNames(`list ${list}`, names(cloud), names(apple));
  }
  const projects = (s: Snapshot) =>
    s.projects.map((p) => (p.area ? `${p.name} [${p.area}]` : p.name));
  differences += diffNames('projects', projects(cloud), projects(apple));
  differences += diffNames('areas', [...cloud.areas].sort(), [...apple.areas].sort());
  differences += diffNames('tags', [...cloud.tags].sort(), [...apple.tags].sort());

  const appleIds = new Set(Object.values(apple.lists).flatMap((l) => l.map((t) => t.id)));
  const cloudIds = Object.values(cloud.lists).flatMap((l) => l.map((t) => t.id));
  const shared = cloudIds.filter((id) => appleIds.has(id)).length;
  console.log(dim(`  ids shared by both backends: ${shared} of ${cloudIds.length}`));
  return differences;
}

try {
  console.log('cloud — the first run downloads the whole history, later runs only the new part');
  const cloud = await snapshot('cloud');
  const first = Object.values(cloud.lists).flat()[0];
  if (first) await timed('get_todo', () => getTodo({ id: first.id }));
  const project = cloud.projects[0];
  if (project) await timed('get_project_todos', () => getProjectTodos({ id: project.id }));
  const logbook = await timed('list logbook', () => listTodos({ list: 'logbook' }));
  console.log(
    dim(
      `  ${LISTS.map((l) => `${l} ${cloud.lists[l]!.length}`).join(' · ')} · logbook ` +
        `${logbook.todos.length} · projects ${cloud.projects.length} · areas ` +
        `${cloud.areas.length} · tags ${cloud.tags.length}`,
    ),
  );

  if (cloudOnly) {
    console.log(green('\ncloud reads work (no comparison: --cloud-only or not macOS)'));
    process.exit(0);
  }

  console.log('\napplescript — the same reads from the Things3 app on this Mac');
  let apple: Snapshot;
  try {
    apple = await snapshot('applescript');
  } catch (err) {
    console.log(red(`  AppleScript unavailable, comparison skipped: ${errorMessage(err)}`));
    process.exit(0);
  }

  console.log('\ncloud vs applescript');
  const differences = compare(cloud, apple);
  if (dumpPath) {
    await Bun.write(dumpPath, JSON.stringify({ cloud, apple, raw: await rawTasks() }, null, 1));
    console.log(dim(`  wrote ${dumpPath}`));
  }
  console.log(
    differences === 0
      ? green('\nno differences')
      : red(`\n${differences} difference(s) — a change made within the last seconds may not have synced yet`),
  );
  process.exit(differences === 0 ? 0 : 1);
} catch (err) {
  console.error(red(`\ncloud check failed: ${errorMessage(err)}`));
  process.exit(1);
}
