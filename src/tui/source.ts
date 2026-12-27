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
  ProjectItem,
  TodoItem,
} from '../types.js';
import { AGENT_AREA, findFolderProjects, missingProjectNotice } from './folder.js';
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
  /** The folder `watch` runs in: the projects bound to it, see `folder.ts`. */
  folder?: string;
  /** The repo root above `folder` — how far up a binding is looked for. */
  root?: string;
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
  /** `AWESOME_THINGS_MCP_URL` / `_MCP_TOKEN`: the remote server the agents already write to. */
  mcp?: { url?: string; token?: string };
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

export const REMOTE_DOWN_HINT = 'set by AWESOME_THINGS_MCP_URL; --server alone reads the local one';

/** `https://host/mcp` (or `/mcp/auth/<token>`) → the server it belongs to, and its token. */
export function parseMcpUrl(value: string): { server: string; token?: string } {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    // Never echo the value: the path form carries the token.
    throw new Error('AWESOME_THINGS_MCP_URL is not a URL — expected https://host/mcp');
  }
  const match = url.pathname.match(/^(.*?)\/mcp(?:\/auth\/([^/]+))?\/?$/);
  const path = (match ? match[1]! : url.pathname).replace(/\/+$/, '');
  const token = match?.[2] ? decodeURIComponent(match[2]) : undefined;
  return { server: url.origin + path, ...(token ? { token } : {}) };
}

/**
 * Where `watch` reads from: `--direct`, `--server`, then `AWESOME_THINGS_MCP_URL` — a remote
 * server on Things Cloud costs this Mac nothing, while every local read is an `osascript`. It
 * gets its own token only, and when it is down the view says so instead of quietly going local.
 *
 * Without it (or with a bare `--server`) it is the local server: it already holds Automation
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
  if (input.server === undefined && input.mcp?.url) {
    const remote = parseMcpUrl(input.mcp.url);
    return {
      server: remote.server,
      tokens: unique([input.token || input.mcp.token || remote.token]),
      downHint: REMOTE_DOWN_HINT,
    };
  }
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

/** A folder re-reads the project list every this many fetches — a new work shows up within ~30s. */
const RELIST_EVERY = 6;

/**
 * The projects bound to a folder (see `findFolderProjects`). One project reads like `watch
 * "<project>"`; several come back as one list, each todo naming its project, and the view groups
 * them. Nothing bound yet — an empty list and a notice, looked up again on every fetch, so the
 * pane can be opened before the agent creates its project. A failed fetch forgets what it found.
 */
function folderSource(reader: Reader, cwd: string, root: string): WatchSource {
  let found: ProjectItem[] = [];
  let fetches = 0;
  let notice: string | undefined;
  const single = () => (found.length === 1 ? found[0] : undefined);
  return {
    get title() {
      return single()?.name ?? basename(cwd);
    },
    get kind(): SourceKind {
      return found.length > 1 ? 'folder' : 'project';
    },
    async fetch() {
      if (found.length === 0 || fetches % RELIST_EVERY === 0) {
        const { projects } = await reader.projects();
        found = findFolderProjects(projects, cwd, root);
      }
      fetches++;
      if (found.length === 0) {
        notice = missingProjectNotice(cwd);
        return [];
      }
      notice = undefined;
      try {
        const todos: TodoItem[] = [];
        for (const project of found) {
          const result = await reader.project(project.name, project.id);
          todos.push(...result.todos.map((t) => ({ ...t, project: t.project || project.name })));
        }
        return todos;
      } catch (err) {
        found = [];
        throw err;
      }
    },
    thingsUrl: () => {
      const project = single();
      if (project) return `things:///show?id=${encodeURIComponent(project.id)}`;
      return found.length > 1
        ? `things:///show?query=${encodeURIComponent(AGENT_AREA)}`
        : undefined;
    },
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
    get kind() {
      return alone ? 'list' : base.kind;
    },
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
  if (options.folder !== undefined) {
    return folderSource(reader, options.folder, options.root ?? options.folder);
  }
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
