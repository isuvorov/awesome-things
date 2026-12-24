import { basename } from 'node:path';
import { getAreaTodos } from '../api/area-ops.js';
import { getProjectTodos, listProjects } from '../api/project-ops.js';
import { listTodos } from '../api/todo-ops.js';
import { errorMessage } from '../server/errors.js';
import type {
  GetAreaTodosResult,
  GetProjectTodosResult,
  ListProjectsResult,
  ListTodosResult,
  TodoItem,
} from '../types.js';
import { findFolderProject, missingProjectNotice } from './folder.js';
import type { SourceKind } from './view.js';
import { hasTag } from './view.js';

export type WatchList = 'inbox' | 'today' | 'anytime' | 'upcoming' | 'someday' | 'logbook';

/** What `watch` polls. `fetch` always asks for every status — `c` filters on screen. */
export interface WatchSource {
  title: string;
  kind: SourceKind;
  fetch(): Promise<TodoItem[]>;
  /** The watched thing in the Things3 app; a project's is known after its first fetch. */
  thingsUrl?(): string | undefined;
  /** Not an error, not data: why the list is empty (a folder whose project does not exist yet). */
  notice?(): string | undefined;
}

export interface SourceOptions {
  project?: string;
  area?: string;
  list?: WatchList;
  /** A folder (the repo root): watch the project bound to it, see `folder.ts`. */
  folder?: string;
  /**
   * Only todos with this tag. Alone it looks through Anytime — every active todo of every
   * project — so `--tag 👑` is everything that waits for the owner, across all agents.
   */
  tag?: string;
  /** Base URL of a running awesome-things server; unset → call Things3 / Things Cloud directly. */
  server?: string;
  /** Bearer tokens to try in order; a 401 moves on to the next one. */
  tokens?: string[];
  /** What to do when the server does not answer — shown before the raw network error. */
  downHint?: string;
  /** Injected in tests. */
  fetchImpl?: typeof fetch;
}

interface Reader {
  project(name: string, id: string | undefined): Promise<GetProjectTodosResult>;
  area(name: string): Promise<GetAreaTodosResult>;
  list(list: WatchList): Promise<ListTodosResult>;
  projects(): Promise<ListProjectsResult>;
}

/** In-process: the same ops the CLI runs, on whichever backend is selected. */
const directReader: Reader = {
  project: (name, id) => getProjectTodos(id ? { id } : { project_name: name }),
  area: (name) => getAreaTodos({ area_name: name }),
  list: (list) => listTodos({ list }),
  projects: () => listProjects({}),
};

/** A slow AppleScript call is fine; a server that never answers must not freeze the status. */
const HTTP_TIMEOUT_MS = 30_000;

/**
 * Through the HTTP API of a running server — the one that already has Automation rights.
 * `tokens` are candidates: the shell, the daemon's plist and the config file can each hold a
 * different one, and only the server knows which is current. A 401 tries the next candidate;
 * the one that worked is kept for every later call.
 */
export function httpReader(
  baseUrl: string,
  tokens: string[] = [],
  fetchImpl: typeof fetch = fetch,
  downHint?: string,
): Reader {
  const base = baseUrl.replace(/\/+$/, '');
  let current = 0;
  async function send(path: string): Promise<Response> {
    const token = tokens[current];
    try {
      return await fetchImpl(`${base}${path}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
      });
    } catch (err) {
      const hint = downHint ? ` \u2014 ${downHint}` : '';
      throw new Error(`${base} does not answer${hint} (${errorMessage(err)})`);
    }
  }
  async function get<T>(path: string): Promise<T> {
    let res = await send(path);
    while (res.status === 401 && current < tokens.length - 1) {
      current++;
      res = await send(path);
    }
    const body: any = await res.json().catch(() => undefined);
    if (!res.ok) {
      const reason = typeof body?.error === 'string' ? body.error : `HTTP ${res.status}`;
      throw new Error(
        res.status === 401 ? `${reason} — pass --token or set AWESOME_THINGS_TOKEN` : reason,
      );
    }
    return body as T;
  }
  return {
    project: (name, id) =>
      get(
        `/api/projects/${encodeURIComponent(name)}/todos${id ? `?id=${encodeURIComponent(id)}` : ''}`,
      ),
    area: (name) => get(`/api/areas/${encodeURIComponent(name)}/todos`),
    list: (list) => get(`/api/todos?list=${encodeURIComponent(list)}`),
    projects: () => get('/api/projects'),
  };
}

interface PortAndToken {
  port?: number;
  token?: string;
}

export interface EndpointInput {
  /** `--direct`: call Things3 / Things Cloud from this process. */
  direct?: boolean;
  /** `--server`: undefined when not passed, '' for the bare flag. */
  server?: string;
  /** `--token`. */
  token?: string;
  /** `AWESOME_THINGS_TOKEN` of this shell (or the config file's, when the shell has none). */
  envToken?: string;
  /** Port this process would serve on: env, then config file, then 32123. */
  defaultPort: number;
  /** Pinned into the installed launchd agent's plist. */
  installed?: PortAndToken;
  /** The config file's own values — what the daemon reads, since launchd gives it no shell env. */
  file?: PortAndToken;
}

export interface Endpoint {
  /** Undefined → direct. */
  server?: string;
  tokens?: string[];
  downHint?: string;
}

const unique = (values: Array<string | undefined>) => [
  ...new Set(values.filter((v): v is string => Boolean(v))),
];

/** The hint for a local server that is down — it is the user's to start, never `watch`'s. */
export const LOCAL_DOWN_HINT = 'start it with `things daemon`, or watch with --direct';

/**
 * Where `watch` reads from. The local server is the default: it already holds Automation
 * access to Things3, while a terminal usually does not (-1743, "Not authorized to send Apple
 * events"). The installed agent's port and token make that zero-config — but its token is only
 * ever sent to localhost, never to a `--server` URL someone typed.
 */
export function resolveEndpoint(input: EndpointInput): Endpoint {
  if (input.direct && input.server !== undefined) {
    throw new Error('--direct and --server exclude each other');
  }
  if (input.direct) return {};
  if (input.server)
    return { server: input.server, tokens: unique([input.token || input.envToken]) };
  // The local server is the daemon: its port and token come from where the daemon reads them.
  const port = input.installed?.port ?? input.file?.port ?? input.defaultPort;
  const tokens = input.token
    ? [input.token]
    : unique([input.installed?.token, input.file?.token, input.envToken]);
  return { server: `http://localhost:${port}`, tokens, downHint: LOCAL_DOWN_HINT };
}

function nonBlank(value: string, what: string): string {
  if (!value.trim()) throw new Error(`${what} name must not be blank`);
  return value;
}

/**
 * The project bound to a folder. Until it exists the source answers an empty list and a
 * notice, and looks again on every refresh — open `watch` first, let the agent create the
 * project later. Once found it is fetched by id; a failed fetch forgets the id, so a project
 * that was deleted or replaced is looked up again.
 */
function folderSource(reader: Reader, folder: string): WatchSource {
  let id: string | undefined;
  let title = basename(folder);
  let notice: string | undefined;
  return {
    get title() {
      return title;
    },
    kind: 'project',
    async fetch() {
      if (!id) {
        const { projects } = await reader.projects();
        const project = findFolderProject(projects, folder);
        if (!project) {
          notice = missingProjectNotice(folder);
          return [];
        }
        id = project.id;
        title = project.name;
        notice = undefined;
      }
      try {
        return (await reader.project(title, id)).todos;
      } catch (err) {
        id = undefined;
        throw err;
      }
    },
    thingsUrl: () => (id ? `things:///show?id=${encodeURIComponent(id)}` : undefined),
    notice: () => notice,
  };
}

/**
 * Exactly one of project, area, list or folder. A project is resolved by name once — every
 * later refresh asks by the id that came back, so renaming the project while it is watched
 * does not break the view, and no refresh pays for a second lookup.
 */
export function createSource(options: SourceOptions): WatchSource {
  if (options.tag === undefined) return baseSource(options);
  const tag = nonBlank(options.tag, 'Tag');
  const alone =
    options.project === undefined &&
    options.area === undefined &&
    options.list === undefined &&
    options.folder === undefined;
  const base = baseSource(alone ? { ...options, list: 'anytime' } : options);
  return {
    get title() {
      return alone ? `#${tag}` : `${base.title} #${tag}`;
    },
    kind: alone ? 'list' : base.kind,
    fetch: async () => (await base.fetch()).filter((todo) => hasTag(todo, tag)),
    thingsUrl: () => base.thingsUrl?.(),
    notice: () => base.notice?.(),
  };
}

function baseSource(options: SourceOptions): WatchSource {
  const picked = [options.project, options.area, options.list, options.folder].filter(
    (v) => v !== undefined,
  );
  if (picked.length > 1) throw new Error('Watch one thing: a project, --area or --list');
  const reader =
    options.server !== undefined
      ? httpReader(options.server, options.tokens, options.fetchImpl, options.downHint)
      : directReader;

  if (options.project !== undefined) {
    const name = nonBlank(options.project, 'Project');
    let id: string | undefined;
    return {
      title: name,
      kind: 'project',
      async fetch() {
        const result = await reader.project(name, id);
        id = result.id ?? id;
        return result.todos;
      },
      thingsUrl: () => (id ? `things:///show?id=${encodeURIComponent(id)}` : undefined),
    };
  }
  if (options.folder !== undefined) return folderSource(reader, options.folder);
  if (options.area !== undefined) {
    const name = nonBlank(options.area, 'Area');
    return {
      title: name,
      kind: 'area',
      fetch: async () => (await reader.area(name)).todos,
      // Areas come back by name only; `show?query=` finds an area by its name.
      thingsUrl: () => `things:///show?query=${encodeURIComponent(name)}`,
    };
  }
  const list = options.list ?? 'today';
  return {
    title: list.charAt(0).toUpperCase() + list.slice(1),
    kind: 'list',
    fetch: async () => (await reader.list(list)).todos,
    // The built-in lists have fixed ids in the URL scheme: inbox, today, upcoming, …
    thingsUrl: () => `things:///show?id=${list}`,
  };
}
