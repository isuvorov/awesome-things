# Project Guidelines

> **This file contains project documentation for developers.** For AI assistant instructions see [CLAUDE.md](../CLAUDE.md).

Guidelines for awesome-things — Things3 JS/TS API, MCP server, CLI, and HTTP API. On macOS it
drives the Things3 app through AppleScript; anywhere else (Linux, Docker) it talks to Things Cloud.

**Important:**
- Update this file after large project changes
- Run `bun run fix` and `bun run test` after each code change

## Stack

| Tool            | Choice                | Notes                          |
|-----------------|-----------------------|--------------------------------|
| Runtime         | Bun                  | macOS (AppleScript) or anywhere (Things Cloud) |
| Language        | TypeScript 5.9+      | Strict mode                   |
| Module System   | ESM (nodenext)       | `"type": "module"` in package.json |
| Build           | tsdown               | Primary builder -> `lib/`      |
| Linting         | Biome                | Code quality and formatting   |
| Testing         | bun:test             | Built-in Bun test runner      |
| Bundle Check    | size-limit           | Bundle size constraints       |
| Release         | semantic-release     | Automated versioning and npm publish |
| CI/CD           | GitHub Actions       | Test on PR, release on push to main |
| Validation      | Zod                  | Input validation schemas      |
| CLI             | yargs                | CLI framework                 |
| MCP             | @modelcontextprotocol/sdk | AI assistant integration |

## Project Structure

**Rule:** Only 5 entry-point files in `src/` root: `index.ts`, `api.ts`, `mcp.ts`, `server.ts`, `cli.ts`. Everything else must be in subdirectories (`tools/`, etc.).

```
src/
├── index.ts              # Aggregator — re-exports from api.ts (and potentially other modules)
├── api.ts                # Public JS/TS API — re-exports all functions and types
├── mcp.ts                # MCP server (stdio transport)
├── server.ts             # HTTP REST API + MCP-over-HTTP (Bun.serve)
├── cli.ts                # CLI (yargs)
├── config.ts             # appName, appVersion, appDescription, defaultPort
├── types.ts              # Zod schemas + inferred types
├── api/                  # Things3 operations (AppleScript)
│   ├── backend.ts        # backendName, cloudOps — routes every op to cloud/ when selected
│   ├── todo-ops.ts       # createTodo, getTodo, listTodos, completeTodo, cancelTodo, deleteTodo, updateTodo, searchTodos
│   ├── errors.ts         # NotFoundError → 404, AmbiguousError → 409 in `handle()`
│   ├── when.ts           # Things' "When" field: schedule / evening / clear
│   ├── url-scheme.ts     # things:/// fallback — token, reminders, checklist items
│   ├── batch.ts          # runBatch — one todo op applied to an array of ids
│   ├── project-ops.ts    # createProject, listProjects, getProjectTodos, updateProject, deleteProject
│   ├── area-ops.ts       # createArea, getAreaTodos — todos sitting directly in an area
│   ├── list-ops.ts       # listTags, listAreas
│   └── move-ops.ts       # moveTodo, moveTodoToProject, moveTodoToArea, moveProjectToArea, removeTodoFromProject, removeProjectFromArea
├── daemon/               # Background launchd agent (macOS)
│   ├── paths.ts          # daemonLabel, daemonPaths, logDir, serviceTarget, serviceId
│   ├── plist.ts          # buildPlist, collectEnvironment, buildPath, resolveProgramArguments
│   ├── launcher.ts       # LAUNCHER_SOURCE, buildInfoPlist, launcherFingerprint, ensureLauncher
│   ├── launchctl.ts      # run, bootstrapService, bootoutService, kickstartService, parseLaunchctlPrint
│   ├── ops.ts            # upDaemon/planUp, installDaemon, uninstallDaemon, start/stop/restartDaemon, daemonStatus
│   ├── logs.ts           # runLogs, logFiles, buildTailArgs
│   └── format.ts         # formatDaemonResult, formatState, tildify, formatBytes
├── cloud/                # Things Cloud backend — no Mac needed
│   ├── client.ts         # ThingsCloudClient: verify, head, items, commit; CloudHttpError, CommitUncertainError
│   ├── state.ts          # CloudState.apply — event log → CloudTask / CloudArea / CloudTag / checklist
│   ├── session.ts        # CloudSession.read / write, cloudSession(), setCloudSession()
│   ├── cache.ts          # cachePath, fileStore, memoryStore — snapshot of the replayed account
│   ├── view.ts           # listOf / inList, findTodo / findProject / findArea, toTodoItem, toProjectItem
│   ├── dates.ts          # today, parseDay, formatDay, formatInstant, parseWhen, parseDeadline
│   ├── ids.ts            # newCloudId, isCloudId, legacyCloudId
│   └── ops.ts            # The 23 operations with the signatures of api/*-ops.ts
├── server/               # HTTP server internals
│   ├── errors.ts         # errorMessage, formatError, isClientAbort
│   ├── guards.ts         # installProcessGuards — unhandledRejection / uncaughtException
│   ├── http.ts           # json, handle, body, ClientError, CORS headers
│   ├── logger.ts         # Request box, ANSI colors, logError
│   ├── mcp-http.ts       # MCP-over-HTTP: stateless transport per request
│   ├── markdown.ts       # escapeHtml, isSafeUrl, renderInline, renderMarkdown — notes as HTML
│   ├── todo-page.ts      # /todo/{id} page: getTodoPage, todoPageResponse
│   └── port.ts           # probePort, APP_ID, MAX_PORT_ATTEMPTS
├── settings/             # User config file
│   ├── schema.ts         # userConfigSchema, toEnvironment, configJsonSchema
│   ├── load.ts           # configPath, parseUserConfig, applyUserConfig, loadUserConfig
│   └── autoload.ts       # Side-effect import that applies the file before config.ts runs
├── tui/                  # `things watch` — full-screen live view, no dependency
│   ├── app.ts            # runWatch: raw mode, alt screen, refresh loop, row-diff repaint
│   ├── source.ts         # createSource (project / area / list), httpReader, resolveEndpoint
│   ├── view.ts           # renderFrame, bodyLines, renderPlain — pure, every frame testable
│   ├── marks.ts          # trackChanges, liveMark — new / done / reopened / changed highlights
│   ├── terminal.ts       # tabTitle, titleSequence (OSC 0), statusSequence (Rex OSC 7501), restore
│   ├── folder.ts         # gitRoot, notePaths, findFolderProject — the project of the current folder
│   ├── keys.ts           # parseKeys — raw stdin → actions, Russian layout included
│   ├── restart.ts        # Ctrl+R: restartCommand, restartEnv, restart (execve, else a child process)
│   └── text.ts           # textWidth, truncate, wrap, clip — terminal columns, emoji, ANSI
├── tools/                # Output helpers
│   ├── completion.ts     # `completion`: zsh/bash Tab-completion script for every bin name
│   ├── rex.ts            # `rex`: Rex init.lua block — Cmd+Alt+W splits with watch in the pane's folder
│   ├── formatters.ts     # CLI output formatting
│   ├── info.ts           # `things info` — package, install source, environment
│   └── parsers.ts        # AppleScript output parsing
└── utils/
    ├── applescript.ts    # AppleScript execution + escaping
    ├── read-gate.ts      # createReadGate — cache + launch budget for osascript reads
    ├── auth.ts           # Token generation, Bearer / path-token checks, safeNextPath
    ├── create-server.ts  # Bun.serve / node:http wrapper with error handling
    ├── mcp-server.ts     # MCP tool registration (23 tools)
    ├── openapi.ts        # OpenAPI spec, Swagger UI, home page
    └── tunnel.ts         # Tunnel providers: localtunnel, ngrok, frp
tests/
├── api.test.ts           # API layer tests
├── applescript.test.ts   # Unit tests for pure AppleScript utility functions
├── read-gate.test.ts     # Read cache, launch budget, invalidation by writes, an hour of 20 panes
├── auth.test.ts          # Token / auth helpers
├── cloud.test.ts         # Cloud backend against an in-memory Things Cloud: ids, dates, replay, ops, 409, cache
├── user-config.test.ts   # config path, zod validation, env precedence, schema freshness
├── launcher.test.ts      # Info.plist, real compile + codesign, exit codes, signal forwarding
├── daemon.test.ts        # plist/env builders, launchctl parsing, log args, daemon report
├── errors.test.ts        # Error formatting, process guards, logError
├── completion.test.ts    # Tab-completion scripts and the --a filter
├── rex.test.ts           # The Rex snippet run in LuaJIT against a fake `rex` (skipped without luajit)
├── formatters.test.ts    # CLI formatters
├── info.test.ts          # Install-source detection and info formatting
├── parsers.test.ts       # AppleScript output parsers
├── server.test.ts        # HTTP + MCP endpoints, resilience
├── tui.test.ts           # watch: text widths, marks, keys, frames, sources, the loop on fake streams
└── types.test.ts         # Unit tests for Zod schemas
docs/
├── guideline.md          # Project guidelines (this file)
└── logo.png              # Project logo
.github/
└── workflows/
    ├── test.yml          # PR testing (macOS)
    └── release.yml       # Auto-release on push to main
```

## Server Reliability

The HTTP server is a long-running process: a single stray rejection must never take it down,
and every failure must be readable in the log.

| Rule | Where | Why |
|------|-------|-----|
| `installProcessGuards()` inside `startServer()` / `startMcpServer()` | `src/server/guards.ts` | The CLI imports these modules, so `import.meta.main` is `false` — guards placed there never run |
| `Bun.serve({ error })` handler | `src/utils/create-server.ts` | Without it Bun prints a bare `error: undefined` and exits |
| `idleTimeout: 0` | `src/utils/create-server.ts` | Bun's 10s default aborts MCP streams and slow AppleScript calls |
| `GET /mcp` → `405` | `src/server/mcp-http.ts` | In stateless mode a server-initiated SSE stream would hang open forever |
| Transport + MCP server closed after every request | `src/server/mcp-http.ts` | One transport per request must not leak |
| Never read `err.message` directly | everywhere | Anything can be thrown, including `undefined`; use `errorMessage()` / `formatError()` |

Errors are printed by `logError()` with name, message, `code`, stack, `cause` chain and aggregated
errors. On a TTY they are drawn above the request box; when stdout is piped they become plain
ANSI-free lines. Client disconnects (`isClientAbort()`) are logged as expected noise, not crashes.

## Commands

```bash
# Build
bun run build              # Build for production (schema + tsdown -> lib-next/, swapped into lib/)
bun run build:schema       # Regenerate config.schema.json from the zod schema
bun run build:icon         # Regenerate assets/AppIcon.icns from docs/logo.png
bun run dev                # Watch mode (tsdown)

# Run
bun run start              # Start MCP server (stdio)
bun run server             # Start HTTP API server (port 32123)
bun run cli                # Run CLI
bun run cli daemon         # Make sure the background agent runs, then follow its logs
bun run cli daemon install # Install the HTTP server as a launchd background agent
bun run cli daemon logs -f # Follow the daemon logs
bun run cli watch "X"      # Full-screen live view of project X (read-only, refreshes every 5s)
bun run cli completion     # Tab-completion script (zsh/bash) — the user appends it to ~/.zshrc
bun run cli rex            # Rex init.lua block: Cmd+Alt+W opens watch beside the current pane

# Testing
bun run test               # Full: lint + types + unit tests + size-limit
bun run test:unit          # Run only unit tests
bun run test:types         # TypeScript type check (tsc --noEmit)
bun run test:lint          # Run biome lint
bun run test:size          # Check bundle size limits
bun run test:readonly      # Real Things Cloud account (.env), reads only; on macOS diffs it against AppleScript

# Fixing
bun run fix                # Auto fix lint & formatting (biome)

# Release
bun run release            # Build + test + semantic-release + npm publish
```

## Architecture

### AppleScript Layer (`applescript.ts`)
- `execute(script)` — runs `osascript` via `node:child_process` (the published bin runs on Node)
- `execute(script, { read: true })` — the same for a script that changes nothing, through the read
  gate (`read-gate.ts`): one launch per script per 3s, concurrent callers share it, and launches
  spend a budget of 60 at once, then one per 5s. Out of budget a known script answers with its last
  value and refreshes in its turn; an unknown one waits. A write is never held back, and it drops
  everything remembered

Why the gate: every `osascript` opens a WindowServer connection. On 2026-12-26 WindowServer died
with `PORT_SPACE` (exit code `0xc40000000004aaaa` — a full table of 305 834 Mach ports) and took the
login session with it; in the hour before, 4 689 of its clients were `osascript`, ~1.4 a second. The
ports lost per launch were not measured, the rate alone fits about one. `things watch` polling the
local server is the likely source: one `osascript` per project per pane every 5 seconds.
- `tellThings(command)` — wraps command in Things3 tell block
- `quoteString(s)` — escapes string for AppleScript
- `buildProperties(props)` — builds property list syntax
- `capitalize(s)` — capitalizes first letter

### Operations (`api/*.ts`)
23 operations grouped by domain. Each takes typed args validated by a Zod schema.

**Completing is not deleting.** `complete_todo` moves a todo to the Logbook as *done* —
using it to get rid of a mistake fills the Logbook with work nobody did. Three separate verbs:

| Verb | AppleScript | Where the todo ends up |
|------|-------------|------------------------|
| `completeTodo` | `set status to completed` | Logbook, as done |
| `cancelTodo` | `set status to canceled` | Logbook, as cancelled |
| `deleteTodo` | `move ... to list "Trash"` | Trash |

`deleteProject` trashes the project along with its todos — `removeProjectFromArea` only detaches it.

### One todo by id (`getTodo`, `/todo/{id}`)
`getTodo({ id })` reads every field AppleScript exposes — notes with their line breaks, deadline,
When (`activation date`), tags, project, area (the project's when the todo has none), created /
modified / completed. Fields are joined by `\x1f`, not a tab: notes hold tabs and newlines.
The date formatter is an AppleScript handler, so it sits *before* the `tell` block — handlers are
not allowed inside one. An unknown id is `-1728`, caught in the script and thrown as
`NotFoundError`, which the HTTP layer answers with 404.

`GET /todo/{id}` is the link to share: a server-rendered page with an *Open in Things* button
(`things:///show?id=…`), `Cache-Control: no-store` and `noindex`. A browser without the cookie gets
`303 → /auth?next=/todo/{id}` and lands back on the todo after signing in. The home page links every
todo there.

Notes are rendered as markdown by `src/server/markdown.ts` — the subset Things3 itself shows:
headings (one level below the todo title), `**bold**`, `*italic*`, `~~strike~~`, `==highlight==`,
`` `code` `` and fenced blocks, lists (nested, ordered, `- [ ]` checklists), quotes, rules, and
links — `[text](url)`, `<url>` and bare `scheme://…`. No dependency on purpose: every piece of text
is escaped before it is wrapped in a tag, so raw HTML in a note shows up as text. A link is
clickable for any scheme except `javascript:`, `vbscript:`, `data:`, `file:` and `blob:` — app links
like `obsidian://` and `things:///` must work. Only `http(s)` opens in a new tab: an app link there
would leave an empty tab behind. Lines inside a paragraph keep their breaks.

### Projects by name (`resolveProjectId`)
`project "X"` in AppleScript compares names case-insensitively and takes the first hit: «РАЗОБРАТЬ»
reads «Разобрать», and the second of two projects called «Здоровье» is unreachable.
`getProjectTodos` therefore resolves the name in JS over `listProjects()` — exact case first, then
case-insensitive, then the name as an id — and talks to Things3 only through `project id "…"`.
Several candidates throw `AmbiguousError` (HTTP 409) listing their ids and areas; pass `id` then.
`listProjects` returns each project's `tags` next to its `area`.

`search_todos` refuses a blank query: `" "` matches every todo and the per-todo loop outlives any
timeout.

### Batch (`api/batch.ts`)
Every todo-targeting operation accepts `ids: string[]` next to `id` / `name`. `runBatch` applies the
single-todo path once per id, sequentially (Things3 answers Apple Events one at a time) and never
aborts on the first failure: the result carries `ids` (the ones that worked) and `results`
(per-id `{ ok, message }`).

### Area todos (`api/area-ops.ts`)
Things3 has no `every to do of area "X"` — it fails with -1728, exactly like
`every project of area "X"`. `getAreaTodos` scans the built-in lists, filters by area name and
de-duplicates by id (Anytime overlaps Today and Upcoming). Todos inside a project have no area of
their own, so they are not returned — use `listProjects({ area })` + `getProjectTodos`.

`createArea({ name })` is `make new area`, but first looks for an area with exactly that name
(`considering case`) and returns it instead. Things3 itself allows two areas with one name, yet
every other operation addresses an area by name, so a twin would be unreachable.

### URL scheme (`api/url-scheme.ts`)
Three things the Things3 AppleScript dictionary does not expose at all: "This Evening", reminder
times and checklist items. They go through `things:///update`, which needs
`AWESOME_THINGS_URL_TOKEN` (Things → Settings → General). Without the token those calls throw with
an explanation instead of silently doing nothing.

### Not supported by Things3
Not gaps in this package — neither AppleScript nor the URL scheme can express them:

| Feature | Why | Workaround |
|---------|-----|------------|
| `repeat` / recurring todos | No `repetition rule` property, no URL-scheme parameter | Set Repeat by hand in Things |
| Headings inside a project | No `heading` class in the dictionary | `things:///json` with `{"type":"heading"}` items |

### Config file (`settings/*.ts`)
`~/.config/awesome-things/config.json` (`$XDG_CONFIG_HOME`, or a path in `AWESOME_THINGS_CONFIG`)
is a second source of the same environment variables, not a parallel settings system.
`applyUserConfig()` validates it with `userConfigSchema` (strict — a typo is an error, not a silently
ignored key), maps it through `toEnvironment()` and writes into `process.env` only where nothing is
set yet, under any accepted alias (`FRP_X` blocks `frp.x` as much as `AWESOME_THINGS_FRP_X` does).
So: flag > env > file > default, and every consumer keeps reading `process.env`.

- **Comments:** JSON has none, so keys starting with `_` or `//` are dropped by
  `stripCommentKeys()` at every depth before zod sees the object, and `configJsonSchema()` adds a
  matching `patternProperties` next to every `additionalProperties: false`. `"_frp": {...}`
  disables a section; a key without the prefix is still a typo and still fails.
- `tests/preload.ts` (bunfig `preload`) points `AWESOME_THINGS_CONFIG` at a missing file — a
  developer's real config must never leak into tests, or make them exit when unreadable.
  It also pins `AWESOME_THINGS_BACKEND=applescript` and deletes `AWESOME_THINGS_CLOUD_*`: Bun
  loads `.env` into `bun test`, and a test must never commit to a real Things Cloud account.
- `autoload.ts` is the first import of each entry point because `config.ts` reads
  `AWESOME_THINGS_PORT` at import time. A broken file exits with code 1 and the zod error — a server
  with half a config (no token) is worse than no server. A mode looser than `600` warns, like ssh.
- `config.schema.json` is generated by `bun run build:schema` (`z.toJSONSchema`), committed, shipped
  in `files` and served by unpkg at `https://unpkg.com/awesome-things/config.schema.json` for the
  `$schema` key. A test compares it with a fresh generation.
- `daemon install` drops file-sourced keys from the plist (`loadUserConfig().keys`) and pins the
  token or port only when they come from a flag or the shell. The daemon rereads the file at start.

### Cloud backend (`cloud/*.ts`)
Things Cloud is the sync server every Things app talks to. It has no public API; the protocol was
reverse-engineered by [nicolai86/things-cloud-sdk](https://github.com/nicolai86/things-cloud-sdk)
and is maintained in [arthursoares/things-cloud-sdk](https://github.com/arthursoares/things-cloud-sdk)
and [wbopan/things-cloud-mcp](https://github.com/wbopan/things-cloud-mcp) (all MIT) — this is a
port of the parts the 23 operations need.

**Selecting it.** `AWESOME_THINGS_BACKEND=cloud` (or `"backend": "cloud"` in config.json); unset
means AppleScript on macOS and the cloud everywhere else. The account comes from
`AWESOME_THINGS_CLOUD_EMAIL` / `AWESOME_THINGS_CLOUD_PASSWORD` (`"cloud": {"email", "password"}`).
Every exported op in `api/*-ops.ts` begins with `cloudOps()` and hands the call over, so MCP, HTTP,
CLI and `/todo/{id}` need no change. `cloudOps()` imports `cloud/ops.js` lazily.

**Protocol.**

| Call | What it does |
|------|--------------|
| `GET /version/1/account/{email}` + `Authorization: Password …` | Checks the login, returns the `history-key` |
| `GET /version/1/history/{key}/items?start-index=N` | One page of the event log; `current-item-index` is the head |
| `POST /version/1/history/{key}/commit?ancestor-index=N` | Appends one batch; `409` if someone else committed after `N` |

An event is `{uuid: {t, e, p}}`: `t` 0 create / 1 modify / 2 delete, `e` the kind (`Task6`,
`Area3`, `Tag4`, `ChecklistItem3`, `Tombstone2`, legacy `Task3`…), `p` the changed fields:

| Field | Meaning | Field | Meaning |
|-------|---------|-------|---------|
| `tt` | title | `tp` | 0 todo · 1 project · 2 heading |
| `nt` | note (`{t:1,v}` full, `{t:2,ps}` patches) | `ss` | 0 open · 2 canceled · 3 completed |
| `st` | 0 Inbox · 1 Anytime/Today · 2 Someday/Upcoming | `tr` | in Trash |
| `sr` / `tir` | "When" day / day it entered Today | `sb` | 1 = This Evening |
| `dd` | deadline day | `ato` | reminder, seconds after midnight of `sr` |
| `pr` / `agr` / `ar` | project / heading / area ids | `tg` | tag ids |
| `sp` | completion time | `rr` | repeat rule — set only on templates (instances point back via `rt`) |

Days are UTC midnight of the calendar day. "Today" is the local date of the process, so a
container needs `TZ`. `rmd` is not a reminder despite the name.

**Which list a todo is in** (`view.ts → listOf`), matched against AppleScript on a real account
with `bun run test:readonly`:

| Item | List |
|------|------|
| `st=0` todo | Inbox |
| todo or project with a "When" day (`tir ?? sr`) | ≤ today → Today, later → Upcoming |
| repeating template (`rr`) | Upcoming on its next day (`tir`) if that is after today, otherwise none |
| `st=2` todo outside any project, `st=2` project | Someday |
| `st=2` todo inside a project, any undated todo of a Someday project | **none** |
| other undated todo | Anytime (which also lists Today's todos, never projects) |

Trashed items and those under a trashed or finished project/heading are in no list; untitled todos
are listed like any other. Logbook is every finished todo.

**Order** (`view.ts → listOrder`) — what AppleScript returns: Inbox by `ix`, then newest first.
Every other list is grouped like the sidebar — no area first, then areas by their `ix`; inside an
area its own todos, then each project by the project's `ix`. Today: Evening last, inside a group
the latest `tir` first, then `ti`. Upcoming: by day, then the groups, then `ix`. Anytime and
Someday: the groups, then `ix`. `list_projects` is sorted by id, byte for byte, like AppleScript.

**Sync and writes** (`session.ts`). One `CloudSession` per process; every call goes through a
promise chain so the cursor and the state never move apart. The first call verifies the login and
loads the snapshot from `cache.ts` if its history key matches, then pulls only the new pages. Reads
reuse a sync younger than 2 s. A write runs `build(state)`, replays the events on a copy (a
malformed event never reaches the server), commits, and applies the events locally:

| Outcome | Handling |
|---------|----------|
| `200` with head = ancestor + 1 | Applied locally, snapshot saved |
| `409` | Another device was first — sync, run `build` again, up to 3 times |
| Timeout / garbled answer | `CommitUncertainError`: pull the log; done if the events are there, otherwise an error. Never resent |
| `404` on items | The account was reset — verify again and rebuild from scratch if the key changed |

**Fail closed.** An unknown record kind or a log schema above 301 is an error, not a guess.
`Settings*` and the Mail to Things queue (`Command`, `Command3`) are ignored on purpose.

**Differences from AppleScript.** Evening, reminders and checklists are native — no URL token.
Two open todos with the same name are an `AmbiguousError` instead of "the first one".
`get_area_todos` with an unknown area is a 404 instead of an empty list. Repeat rules and
headings exist in the cloud but are not written yet.

**Docker.** `Dockerfile` (Bun on Alpine + `tzdata`, user `bun`, `XDG_DATA_HOME=/data`) and
`docker-compose.yml` (refuses to start without the account and `AWESOME_THINGS_TOKEN` — with no
TTY there is no banner, so a generated token could never be read).

**Checking a real account.** `bun run test:readonly` (`scripts/cloud-check.ts`) reads every list,
project, area and tag through the cloud backend with the account from `.env` (Bun loads it) or
`config.json`, then — on macOS, unless `--cloud-only` — reads the same through AppleScript and
prints what differs by name and order. It calls read ops only, never a write. `--dump` also
writes `.cloud-check.json` (gitignored): both sides by id plus every task's raw fields, notes stripped. `HOST_PORT` moves the published
port off 32123 when the Mac's own server already holds it.

### Tunneling (`utils/tunnel.ts`)
Three providers for exposing the local HTTP server remotely:
- **localtunnel** — default, no config, uses `localtunnel` npm package
- **ngrok** — uses `@ngrok/ngrok`, requires `NGROK_AUTHTOKEN`
- **frp** — spawns `frpc` binary, requires `FRP_SERVER_ADDR` env, self-hosted

CLI flag: `--tunnel`, `--tunnel=ngrok`, `--tunnel=frp`. Also via env: `AWESOME_THINGS_TUNNEL`.

### Daemon (`daemon/*.ts`)

`things daemon` runs the HTTP server as a **launchd user agent** — the only supervisor on macOS
that starts a job at login, keeps it alive and can reach the Aqua session AppleScript needs.

| Piece | Path |
|---|---|
| Agent | `~/Library/LaunchAgents/com.isuvorov.awesome-things.plist`, mode `600` |
| Stdout | `~/.local/share/awesome-things/logs/server.log` |
| Stderr | `~/.local/share/awesome-things/logs/server.error.log` |
| Service id | `gui/<uid>/com.isuvorov.awesome-things` |

Subcommands: `up` (the default), `install`, `uninstall`, `start`, `stop`, `restart`, `status`,
`logs`. All of them accept `--json`, because they return a plain `DaemonResult` that `format.ts`
renders.

**`things daemon` with no subcommand is the one command to remember.** It makes the daemon run
from whatever state it is in and then attaches to the logs:

```bash
things daemon                 # install if needed → start if down → follow the logs
things daemon --no-attach     # same, but print the status and exit
things daemon --port 41234    # a plist setting rewrites the agent (see planUp)
```

`planUp()` in `ops.ts` is the pure decision table behind it:

| Found state | Action | Why |
|---|---|---|
| No plist | `install` | First run |
| A plist setting was passed | `install` | `start` would silently ignore `--port`/`--token`/`--tunnel`/`--domain` |
| Installed plist ≠ what install would write now | `install` | `isPlistStale()` — a plist from an older version (no launcher, a deleted Cellar runtime path) would otherwise be started unchanged forever |
| `/health` answers | nothing | A needless restart hands the tunnel domain to a new process |
| launchd runs it, nothing answers | `restart` | `bootstrap` would return "already loaded" and change nothing |
| Installed and down | `start` | — |

Attaching is suppressed for `--json` and for a non-TTY stdout, so scripts and pipes still
terminate. `Ctrl+C` ends the `tail`, never the daemon — which is what the follow banner says.

The design decisions worth knowing:

- **The token is pinned into the plist.** A background server cannot print a freshly generated
  token anywhere the user will see it, so `install` resolves it once — `--token`, then
  `AWESOME_THINGS_TOKEN`, then the token in an already-installed agent, then a generated one —
  and writes the plist with mode `600`. `--no-token` also drops an inherited token from the
  environment and appends `--no-token` to the arguments, since env cannot express "no auth".
- **launchd starts a job with almost no environment.** `collectEnvironment()` bakes in `HOME`,
  a `PATH` that begins with the runtime's own bin dir (so `frpc` and `bun` resolve) and every
  `AWESOME_THINGS_*`, `AWESOME_THINGS_FRP_*`, `FRP_*` and `NGROK_AUTHTOKEN` variable found in the
  installing shell. Unrelated variables are never copied. Changing a variable means re-running
  `daemon install`.
- **`KeepAlive` is `{ SuccessfulExit: false }`, not `true`.** `startServer()` exits **0** when it
  finds the port already served by its own twin; an unconditional `KeepAlive` would respawn it
  every 10 seconds forever. A crash still restarts, throttled by `ThrottleInterval: 10`.
- **`ProgramArguments` is `[launcher, process.execPath, realpath(argv[1]), 'server']`.** Never
  the bin itself: after `npm link` it is a symlink, and its exec bit and shebang cannot be trusted —
  launchd would fail with a bare "Operation not permitted".
- **Sign with a Team ID whenever possible.** Background Task Management and the Automation prompt
  take a background item's name and icon from its code signature. An ad-hoc signature has no Team
  ID, so Login Items shows a generic "exec" — on macOS 27 even with an icon, `LSUIElement` and
  `AssociatedBundleIdentifiers` ([dotsync#11](https://github.com/pungoyal/dotsync/issues/11)).
  `findSigningIdentity()` parses `security find-identity -v -p codesigning` and picks
  "Developer ID Application", then "Apple Development" (free with an Apple ID in Xcode — enough on
  the machine that signs). `AWESOME_THINGS_SIGN_IDENTITY` / `signIdentity` takes a SHA-1 or part of
  a name, `-` forces ad-hoc. A refused key falls back to ad-hoc with a warning, and the stamp records
  what was actually used so the next install retries. The identity is part of the fingerprint:
  switching certificates rebuilds the bundle and costs one Automation prompt. No hardened runtime
  (`--options runtime`): it would require the `com.apple.security.automation.apple-events`
  entitlement before tccd shows anything. `--timestamp=none` keeps signing offline.
- **No Homebrew Cellar paths in the plist.** `process.execPath` under Homebrew is
  `/opt/homebrew/Cellar/node/<version>/bin/node`, which `brew upgrade` deletes. `stableExecPath()`
  uses `<prefix>/bin/<name>` instead whenever that symlink resolves to the same file.
- **The launcher is the Automation identity (`launcher.ts`).** macOS grants Apple Events to the
  *responsible process*, and children inherit it: `osascript` from a terminal acts as the terminal,
  under launchd it acts as the job binary — `bun` or `node`. Granting those would let every script
  on the runtime drive Things3. `install` therefore builds
  `~/.local/share/awesome-things/awesome-things.app`: an `Info.plist` with
  `CFBundleName = awesome-things`, `CFBundleIdentifier = com.isuvorov.awesome-things`,
  `LSBackgroundOnly` and `NSAppleEventsUsageDescription`, plus a ~40-line C program compiled with
  `xcrun cc` that `posix_spawn`s the runtime, forwards SIGTERM/SIGINT/SIGHUP and exits with the
  child's code (128 + signal on a kill, so KeepAlive behaves as before). The bundle is ad-hoc signed
  with `codesign -s - --identifier com.isuvorov.awesome-things`, and macOS asks
  "awesome-things wants to control Things3". The source and the `launcher.sha256` stamp sit
  *next to* the bundle — writing into it after signing breaks the seal. `launcherFingerprint()`
  hashes only the C source and Info.plist (with a fixed version), so an npm release never
  triggers a rebuild: every rebuild is a new signature and a new prompt. No compiler → a warning
  and the old behaviour; `--no-launcher` opts out. `status` shows the identity as `Runs as:`.
  The bundle carries `assets/AppIcon.icns` (`CFBundleIconFile`), copied in *before* signing so the
  seal covers it; `findAppIcon()` searches upwards because `src/daemon/` and the flattened `lib/`
  sit at different depths. After signing, `lsregister -f` registers the bundle with LaunchServices
  so System Settings can resolve it, and the launchd plist names it in
  `AssociatedBundleIdentifiers`: Login Items attributes a bare launchd job by its executable and
  draws a generic "exec" icon otherwise (the bundle icon alone did not change that). The icon
  is part of `launcherFingerprint()`: replacing it rebuilds the bundle and costs one prompt.
  `bun run build:icon` (`scripts/app-icon.ts`) regenerates it from `docs/logo.png`, cropped to the
  tray with the star — the lettering is unreadable at 32px.
- **`install` refuses to start over a hand-started server — but not over itself.** "This app
  answers `/health`" is the daemon just as often as a manual server, so `portOwner()` compares the
  pid `/health` reports with the pid from `launchctl print`. A manual server gets the plist written,
  nothing bootstrapped and a warning naming its pid — that keeps an install from stealing the frp
  domain. The daemon itself is booted out and bootstrapped again, because a rewritten plist does
  nothing to a job that is already running. With no pid (old build, wrong token) launchd running
  the job decides: a manual server on the port would have made the daemon exit.
- **`install` is idempotent.** It compares the plist it would write with the one on disk byte for
  byte; `planInstall()` restarts the daemon only when they differ. Three installs in a row cost at
  most one restart — every restart hands the frp domain to a new process.
- **Reload is bootout → wait → bootstrap → kickstart.** `bootout` returns before launchd has torn
  the job down, and a bootstrap inside that window fails with `Input/output error`, which
  `bootstrapService` has to treat as "already loaded" — so `waitUntilUnloaded()` polls
  `launchctl print` first. `bootstrap` then leaves the spawn to launchd, which holds it back for
  `ThrottleInterval` (10s) after a recent exit or kill; `kickstart` without `-k` runs the job
  "regardless of its configured launch conditions". When `/health` still stays silent,
  `explainUnhealthy()` says whether the job is not loaded, loaded but not running, or running and
  mute — only the last one is the Automation prompt.
- **Two independent truths in `status`.** `launchctl print` says whether launchd runs the job;
  `probePort()` says whether it answers `/health`. A job can be `running` and dead to HTTP (for
  example while macOS waits for Automation approval), so both are reported.

**Where the logs live.** `~/.local/share/awesome-things/logs/`, matching every other tool on this
machine (`~/.local/share/openhealth/logs/`, `~/.local/share/vibe-manager/logs/`) rather than the
macOS `~/Library/Logs`. `AWESOME_THINGS_LOG_DIR` overrides the directory outright, `XDG_DATA_HOME`
moves the base. The paths are frozen into `StandardOutPath`/`StandardErrorPath`, so changing either
variable needs a fresh `daemon install`.

**The log holds events, not the banner.** Without a TTY, `startServer()` skips
`printStartupBanner()` — MCP client configs are setup help for a person, and they contain the
token — and writes `logEvent()` lines in the request-line format instead: `started` (version, pid,
URL, busy-port note, auth on/OFF, config file), `tunnel` (provider and public URL) and `stopped`
(SIGTERM from launchd, SIGINT). The signal handlers exit 143/130, not 0: KeepAlive's
`SuccessfulExit: false` must still treat a kill as something to recover from.

**Logs are the only UI a daemon has.** `logger.ts` already degrades to plain, ANSI-free lines when
stdout is not a TTY, so the files stay readable. `daemon logs` shells out to `tail` with `-F`
(not `-f`), which survives the 10 MB rotation to `.1` performed on install and restart:

```bash
things daemon logs                 # last 50 lines of both streams
things daemon logs -f              # follow live
things daemon logs -f --err        # errors only
things daemon logs -n 200 --out    # more request history
things daemon logs --clear         # truncate
```

> `-f` is also the global alias for `--format`, and that collision cuts both ways. A middleware
> with `applyBeforeValidation` resets a non-string `--format` to `pretty`, otherwise yargs rejects
> `daemon logs -f` on its choices check. In the other direction yargs hands the `--format` default
> `'pretty'` to `follow` through the same alias — a truthy string that made a plain `daemon logs`
> tail forever. `wantsFollow()` accepts only `true`, so following stays opt-in.

**Colour in the log files.** `isInteractive` (a real TTY, so cursor tricks are safe) and `useColor`
are deliberately separate: launchd gives the daemon no TTY, but its log file is read back through
`tail` in a terminal, where ANSI is what you want. `daemon install` therefore writes `FORCE_COLOR=1`
into the plist by default; `--no-color` leaves it out for greppable plain text, and an inherited
`NO_COLOR` always wins inside the logger.

Everything except the actual `launchctl`/`tail` calls is a pure function and covered by
`tests/daemon.test.ts`. The agent sandbox cannot write to `~/Library`, so `install` can only be
verified by the user in a real terminal.

### Live view (`tui/*.ts`, `things watch`)

A read-only full-screen view of one project, area or list, meant for a terminal pane next to an
agent that works through its todos. No TUI library: ANSI sequences on the alternate screen.

| Rule | Why |
|------|-----|
| Fetches never overlap — the next one is scheduled when the previous one *ends* | A slow AppleScript call stretches the cycle instead of stacking `osascript` processes |
| A failed fetch keeps the last list, the error goes to the status line and stays until a fetch succeeds | A server restart or a busy Things3 must not blank the pane |
| The status line is empty while all is well: no clock, no scroll counter, no "updating…" | The owner needs to know only when it broke; a hung server becomes an error after `HTTP_TIMEOUT_MS` |
| Completed todos leave the view an hour after they were ticked off (`DONE_FRESH_MS`, by `TodoItem.completedAt`); `c` / `--done` show all, a pipe prints all | The view answers "what is being done" and "what waits for me"; a script has no `c` |
| `--tag X` filters any source; alone it reads Anytime, so `--tag 👑` spans every project | The owner's one pane for everything that waits for them, without a list-by-tag op |
| No arguments → `findFolderProjects(cwd, gitRoot)`: open projects bound (`path:`) to cwd or below → else the nearest bound folder above, up to the root → else named like the repo folder in *AI Space* | One project per *work*: a life manager has many projects on one folder and shows them all; a work folder shows its own; a subfolder of a one-project repo still finds it |
| Several projects → kind `folder`: todos keep their project, the view draws a rule per project, 👑 stay on top with the project named; the project list is re-read every 6th fetch | New works show up within ~30s without listing every project of the account every 5s |
| The rule under the header carries the folder (`headerRule()`, `shortPath()`), for a project or a folder only: dim when the title is its name, bright when not | A project is named after the work, so the name alone may not say which repo the pane belongs to; in the rule it takes no row |
| Ctrl+R replaces the process (`restart()`: `execve`, same pid; a child process on Node before 22.15 and Bun) with the command it was started by, minus the variables `config.json` had set | A pane stays open for days while the program is updated; node goes by `argv0`, since `execPath` is a versioned path that `brew upgrade` removes |
| A folder without a project shows a notice (not an error) and is looked up on every refresh; a failed fetch forgets the id | The pane can be opened before the agent creates the project, and follows it if it is replaced |
| A project is resolved by name once, then fetched by the id that came back | No second lookup per refresh, and renaming the project does not break the view |
| `view.ts` is pure (state + size + now → lines) | Every frame is asserted on in `tests/tui.test.ts`; `app.ts` only paints |
| Only changed rows are repainted, inside synchronized output (`?2026`) | No flicker on the 1s tick (fading marks, a new day); terminals without `?2026` ignore it |
| Autowrap is off while the view runs | A line exactly as wide as the pane must not scroll the screen |
| Links are OSC 8 (`hyperlink()` in `text.ts`): todo → `things:///show?id=`, title → project / area (`show?query=`) / list, notes → `findUrls()` | Cmd+click needs no mouse mode, so text selection keeps working; `show` needs no URL-scheme token |
| `clip()` skips OSC as well as CSI and closes a link it cut | An unclosed OSC 8 turns every following row into the same link |
| `findUrls()` lives in `server/markdown.ts`, next to the renderer | The web page and the terminal agree on what a link in the notes is, and on the unsafe schemes |
| Tab title via OSC 0, saved with `CSI 22;0t` and restored with an empty title + `CSI 23;0t` | The tab says what is watched and what the plan is up to: `▶️` a todo is `now`, `👑` one waits for the owner and none is `now` (both name it: `… · N for you: <first todo>`), `📋` open but idle (or no project yet), `✅` nothing open today; a terminal without a title stack falls back to its default instead of keeping ours |
| 👑 todos → Rex Program Status Protocol, OSC 7501 `state=blocked:kind=question`, base64 `title`/`msg` within 192/2048 bytes; none, or a todo is `now` → `state=clear` | `blocked` is "cannot continue until the user does something". Rex marks an unfocused tab and the session picker; other terminals ignore unknown OSCs, as the protocol expects |
| Title and status are written only when they change | Claude Code's once-a-second title rewrite restarts terminal animations — we do not repeat that |
| Widths come from `text.ts`, not `Bun.stringWidth` | The published bin runs on Node; names hold Cyrillic, emoji and CJK |
| `clip()` cuts coloured lines and ends a cut with `\x1b[0m` | A colour opened before the cut never bleeds into the next row |
| The terminal is restored on `q`, Ctrl+C, SIGTERM/SIGHUP and on `process.exit` | A crashed view must not leave the shell invisible and in raw mode |
| No TTY on stdin or stdout → one frame, no colour unless `FORCE_COLOR` | `things watch \| cat` and scripts get the list and exit |
| `AWESOME_THINGS_MCP_URL` (+ `_MCP_TOKEN`) → reads from that server; a bare `--server` picks the local one | A remote server on Things Cloud launches no `osascript` here. When it is down the view says so — falling back to local would bring the polling back unnoticed |
| Without it reads through the local server, `--direct` calls Things3 in-process | A terminal has no Automation access (`-1743`); the daemon's launcher already has it |
| Port: plist (`installedServer()`) → config file (`readUserConfig()`) → `defaultPort` | The daemon runs under launchd without the shell env — it serves on what the plist and the file say |
| Tokens: `--token`, else plist → config file → `AWESOME_THINGS_TOKEN`, a 401 tries the next | The shell's token can differ from the daemon's (it once did: `Unauthorized`); only the server knows which is current. They go only to localhost, never to a typed `--server` |
| A local server that is down is an error in the view, retried every interval | Starting the server is the user's step (`things daemon`), never `watch`'s |

Signal tags (`NOW_TAG`, `YOU_TAG` in `view.ts`): an open todo tagged `👑` (or the older `you`)
waits for the owner and goes to a *waiting for you* block on top with its first note line, counted
in the header; `now` is the agent's current step (`▶`, bold). Tags compare case-insensitively and
ignore U+FE0F. The crown wins when both are set; done todos ignore them; neither
is printed in the tag line. This is the contract the `life:agent-plan` skill writes against.

Put off (`isLater()`): an open todo whose `when` is after today leaves the *waiting for you* block,
the header count, the tab title and the Rex status, and is listed under *later*, soonest first. On
the day it returns by itself. `now` is never put off; 👑 + `now` + a later day is. `when` comes with
every todo list (`TodoItem.when`, both backends); an older server does not send it, and then nothing
is ever *later* — the server has to be updated together with the CLI.

Someday (`isSomeday()`): the same for an open todo put off without a day — a *someday* block after
*later*, icon `◌`. `when` is empty for it exactly as for Anytime, so the lists carry
`TodoItem.someday`, set only when true. Things Cloud knows it for every todo (`st=2`, no day); with
AppleScript only the Someday list itself says so — a someday todo inside a project is in no list and
has no property for it, and there it still looks like an open one. `isPutOff()` is both.

Header (`headerCounts()`): `open` is what can be done today. What is put off is counted apart, and
instead of `0 open` when nothing else is left. `canceled` is never part of `done`, in the header or
in the rule over the closed ones. Next to an `open` the put-off counts, and `canceled` always, are
dropped when the title would be cut: the blocks say them too.

In Today (`isInToday()`): an open todo whose `when` is today or earlier gets a yellow `☀` before its
name, where Things3 draws its star. The Today list itself shows none: every row would have one.
This Evening (`TodoItem.evening`, Things Cloud only) gets a blue `☾` instead, in the Today list too;
one left from an earlier evening is in plain Today again.

Colours: the todo's *name* carries its state, not only the icon (`nameColor()` in `view.ts`).

| State | Icon | Name |
|---|---|---|
| Waits for the owner | magenta `♛` | bold white |
| In progress (`now`) | yellow `▶` | bold yellow |
| To do | cyan `○` | cyan |
| Put off: When after today | gray `♛` / `○` | gray, the day (`◷ Wed 2026-12-30`) in white |
| Put off: Someday | gray `♛` / `◌` | gray |
| Done / cancelled | green `✓` / gray `✗` | dim |

`things list` and the web pages use the same states (`stateIcon()` in `formatters.ts`, plain format:
`[ ]`, `[x]`, `[-]` for canceled).

Cyan text in the body means "to do", so tags are gray and the per-project rules are bold white. In
the status line the first `loading…` is yellow and an error is red.

Marks: a todo added, completed/cancelled, reopened or edited since the previous fetch gets a
coloured bar for `MARK_MS` (30s). The first load marks nothing. Keys are mapped on both QWERTY and
the Russian ЙЦУКЕН layout.

The interactive loop cannot be run inside the agent sandbox (`openpty` is denied); it is covered
by `runWatch` tests on fake streams, and the real thing is the user's step.

### Interfaces
- **JS/TS API** (`api.ts`) — `import { createTodo } from 'awesome-things'`
- **MCP server** (`mcp.ts`) — stdio transport for Claude/Cursor
- **CLI** (`cli.ts`) — `things add "Buy milk"`, `things watch "Project"` (live view)
- **HTTP server** (`server.ts`) — `curl http://localhost:32123/api/todos`
- **Aggregator** (`index.ts`) — re-exports everything from `api.ts`

### Authenticating an MCP client (`utils/auth.ts`)

`checkAuth()` accepts the token three ways, and the startup banner prints a ready config for the
first two:

| Way | For whom |
|---|---|
| `Authorization: Bearer <token>` | Any client that can set headers — **prefer this** |
| `/mcp/auth/<token>` in the URL | Clients that cannot: ChatGPT connectors, plain browsers |
| `awesome_things_token` cookie | The web UI, set once by `POST /auth`, `HttpOnly` |

The header form keeps the token out of the URL, out of shell history and out of any log that
records paths — `maskSecrets()` has to redact `/mcp/auth/<token>` precisely because the path form
leaks it otherwise. The banner prints both configs whenever a token exists, for localhost and for
the tunnel URL alike.

## macOS permissions

AppleScript is the only way to drive Things3, and macOS gates it twice:

1. **Things3 must be running.** A stopped app hands out no scripting dictionary.
2. **The host process needs Automation access** to Things3 — System Settings → Privacy &
   Security → Automation. The permission belongs to the app that *launched* the process
   (Terminal, iTerm, your editor, the agent runtime), not to `node`.

Without the dictionary, AppleScript stops recognising Things3's terms: `to do` is no longer a
class, `projects` becomes an undefined variable, and every call fails at once with -2740 / -2741 /
-1743. `isTerminologyFailure()` in `src/utils/applescript.ts` detects that and explains the real
cause instead of forwarding the raw osascript text.

**Sandboxed environments** (agent runtimes, CI, anything without Apple Events access) cannot reach
Things3 at all: even `osacompile` fails with -2741, so integration behaviour cannot be verified
there. `open things:///...` may still work, since that is a URL hand-off rather than an Apple
Event. Unit tests mock `execute()` and run anywhere.

## Lint

Biome configuration:
- Recommended rules, `noExplicitAny: off`
- `useImportExtensions: error` — enforces `.js` extensions in imports
- 2-space indent, 100-char line width, single quotes, semicolons
- Scope: `src/**/*.ts` and `tests/**/*.ts`

## CI/CD

GitHub Actions runs on **macOS** (required for AppleScript):

### Test (on PR to main)
1. Setup Bun + Node.js 22
2. Install deps, build, test

### Release (on push to main)
Runs on `macos-15-intel`: arm64 macOS runners run out of capacity, and GitHub drops a job nobody picked up
in 15 minutes — no release, no error in the code. Do not push while a release runs: semantic-release skips a
commit that is behind `main`.

1. Setup Bun + Node.js LTS
2. Build, test, semantic-release (npm + GitHub release)

## Size Limits

| Entry              | Limit  | Note                         |
|--------------------|--------|------------------------------|
| `lib/index.js`     | 16 KB  | Main API incl. the lazily loaded cloud backend (zod ignored) |
| `lib/utils/applescript.js` | 2 KB | AppleScript utilities |

## Package Exports

```typescript
// Main API (via index aggregator)
import { createTodo, listTodos, completeTodo } from 'awesome-things';

// Direct API import
import { createTodo, listTodos, completeTodo } from 'awesome-things/api';

// MCP server
import 'awesome-things/mcp';

// HTTP server
import 'awesome-things/server';

// CLI
import 'awesome-things/cli';

// Individual modules
import { execute, tellThings } from 'awesome-things/applescript';
```
