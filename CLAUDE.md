# awesome-things

> **This file contains instructions for AI assistants (Claude).** For project documentation see [docs/guideline.md](docs/guideline.md).

Things3 JS/TS API, MCP server, CLI, and HTTP API — on macOS via AppleScript, anywhere (Linux,
Docker) via Things Cloud.

**Important:**
- **Отвечает за проект — агент.** Commit and push to `main` yourself, unsigned, without asking
- **The assistant's name in this repo is Гондон.** Answer to it, and use it when referring to yourself
- **ALWAYS** update this file and docs/guideline.md when changing scripts, structure, dependencies, or commands — do it in the same step, not after
- Run `bun run fix` if all ok run `bun run test` after each code change
- Before saying "done", always run full `bun run fix` and `bun run test` (partial runs are ok for debugging)
- Always write tests for new functionality (schemas, API, HTTP endpoints)
- Default to using Bun instead of Node.js
- **NEVER start a background or long-lived process here** — see Working Agreement below, this one has already cost an hour

## Working Agreement

Hard-won rules. Every line here is a mistake that was actually made in this repo — read it before
touching git or starting anything.

### Never start a server
`AWESOME_THINGS_TUNNEL=frp` is set in the user's environment and is inherited by every shell. Any
`bun run src/server.ts` — even "just a local check on a spare port" — silently opens its own `frpc`
and **seizes the production domain**, because frp hands the domain to whoever connected last. The
symptom is maddening: the domain answers, serves the right code, and rejects the correct token,
because it is now a different process.

`awesome-things daemon install` / `start` / `restart` start that same server through launchd — they
are the same mistake with a different name, and the agent survives your shell. Write the code, hand
the command to the user, never run it yourself. `daemon status` and `daemon logs` are read-only and
safe (the agent sandbox cannot write to `~/Library`, so even `install` fails there with `EPERM`).

The user already runs a server. Use it instead of starting one:
- `http://localhost:32123`, bearer token in `$AWESOME_THINGS_TOKEN` (already in the shell)
- `AWESOME_THINGS_URL_TOKEN` is a different thing — the Things URL-scheme token, not for HTTP
- ask the user to start it if it is down; do not start it yourself
- if a stray process must be found: `lsof -nP -iTCP -sTCP:LISTEN` and `lsof -nP -iTCP | grep frpc`

### Rebuild `lib/` yourself after every change in `src/`
The user's `awesome-things` / `things` binary and the launchd daemon both run **this repo's
`lib/cli.js`** (linked, not the npm release). A change that is only in `src/` does not exist for
the user: run `bun run build` right after `bun run test` passes, before handing anything over —
never leave it for the user. Building is not starting a server and is always safe: it goes to
`lib-next/` and `scripts/swap-lib.ts` renames it into place, so nobody ever finds `lib/` half-written.
Never point tsdown at `lib/` directly — it empties the folder first, and a `plan` window was refused
in that second.

### Verify against the real Things3 through that server
Agent bash has no Apple Events access: `osascript` dies with -2741 and the Things3 dictionary never
loads, with or without a sandbox. The user's server process does have the rights, so real
verification means HTTP calls to `localhost:32123`. Unit tests mock `execute()` and prove nothing
about Things3 behaviour. Use scratch objects (`__mvp-check-*`) and delete them afterwards.

### Git
- **Commit to `main` directly.** No branches unless the user asks for one.
- **Never `git add -A` / `git add .` / `git commit -a`.** Stage explicit paths and read
  `git diff --staged --stat` before committing. A blind `add -A` once shipped two 61 MB
  `.bun-build` leftovers of an interrupted `bun build --compile` into `main`, and purging them
  took a rewrite of 25 published commits and their release tags.
- **Author:** the environment forces `GIT_AUTHOR_NAME`/`GIT_COMMITTER_NAME` to `isuvorovBOT`, which
  overrides `.gitconfig`. Checking `git config user.name` does not reveal this. Always export all
  four before committing:
  ```bash
  export GIT_AUTHOR_NAME="Igor Suvorov" GIT_AUTHOR_EMAIL="hi@isuvorov.com"
  export GIT_COMMITTER_NAME="Igor Suvorov" GIT_COMMITTER_EMAIL="hi@isuvorov.com"
  ```
- **Messages:** one line, Conventional Commits, in the style of the existing history. No body, no
  Claude attribution, no co-author trailers.
- **The agent owns this repo: commit unsigned and `git push` yourself.** The user said so
  outright — no signatures, no "run this command" hand-offs. `~/.gnupg` is unreadable from the
  sandbox anyway. Never leave finished work unpushed waiting for the user, never ask them to sign
- Pushing `main` triggers semantic-release: `feat:` → minor, published to npm automatically.
  Run `bun run fix`, `bun run test` and `bun run build` before every push

### Sandbox limits
`ps`, `kill`, `~/.gnupg` and Apple Events are all denied. Never pipe a `kill` through `2>/dev/null`
— the error is the only thing that tells you the process is still alive.

## Main Commands
```bash
bun run build       # Build the project (schema + tsdown -> lib-next/, then swapped into lib/)
bun run build:schema  # Regenerate config.schema.json from src/settings/schema.ts
bun run build:icon  # Regenerate assets/AppIcon.icns (launcher icon) from docs/logo.png
bun run test        # Run lint + types + unit tests + size-limit
bun run test:lint   # Run only lints (biome)
bun run test:types  # Check TypeScript types (tsc --noEmit)
bun run test:unit   # Run only unit tests
bun run test:unit:coverage  # Run unit tests with coverage report
bun run test:size   # Check bundle size limits
bun run test:readonly  # Real Things Cloud account, reads only: cloud vs AppleScript (needs .env)
bun run fix         # Fix lint errors
bun run start       # Start MCP server
bun run server      # Start HTTP API server (port 32123)
bun run cli         # Run CLI
bun run cli watch "X"  # Live full-screen view of project X — needs a real TTY, the user's step
```

## Structure

**Rule:** Only 5 entry-point files allowed in `src/` root: `index.ts`, `api.ts`, `mcp.ts`, `server.ts`, `cli.ts`. All other code must live in subdirectories (`tools/`, etc.).

```
src/
├── index.ts              # Aggregator — re-exports from api.ts
├── api.ts                # Public JS/TS API — re-exports all functions and types
├── mcp.ts                # MCP server (stdio transport)
├── server.ts             # HTTP REST API + MCP-over-HTTP (Bun.serve)
├── cli.ts                # CLI (yargs)
├── config.ts             # appName, appVersion, appDescription, defaultPort
├── types.ts              # Zod schemas + inferred types
├── daemon/               # launchd background agent (macOS)
│   ├── paths.ts          # Label, plist path, log paths, launchctl service id
│   ├── plist.ts          # Pure plist/env/argv builders
│   ├── launcher.ts       # awesome-things.app — the identity Automation is granted to
│   ├── launchctl.ts      # bootstrap / bootout / kickstart / print + output parsing
│   ├── ops.ts            # up/planUp, install, uninstall, start, stop, restart, status
│   ├── logs.ts           # tail / follow / clear the log files
│   └── format.ts         # Human-readable daemon report
├── api/                  # Things3 operations (AppleScript)
│   ├── backend.ts        # backendName / cloudOps — every op's first line routes to cloud/
│   ├── todo-ops.ts       # Todo operations (create, get, list, complete, cancel, delete, update, search)
│   ├── errors.ts         # NotFoundError → HTTP 404, AmbiguousError → HTTP 409
│   ├── when.ts           # Things' "When" field (schedule) — not the deadline
│   ├── url-scheme.ts     # things:/// fallback — evening, reminders, checklists
│   ├── batch.ts          # runBatch — one todo op applied to an array of ids
│   ├── project-ops.ts    # Project operations (create, list, get todos, delete)
│   ├── area-ops.ts       # createArea, todos sitting directly in an area
│   ├── list-ops.ts       # Tags and areas listing
│   └── move-ops.ts       # Move and remove operations
├── cloud/                # Things Cloud backend — the same 23 ops without a Mac
│   ├── client.ts         # HTTP: verify (history key), items pages, commit; 429 back-off
│   ├── state.ts          # Event log → tasks / areas / tags / checklist; fails closed on unknown kinds
│   ├── session.ts        # Serialized sync + write: 409 re-base, uncertain commit → reconcile
│   ├── cache.ts          # Snapshot of the replayed account (~/.local/share/awesome-things/cloud/)
│   ├── view.ts           # Which list a todo is in, name/id resolution, → TodoItem / ProjectItem
│   ├── dates.ts          # Day stamps (UTC midnight), parseWhen → st/sr/tir/sb/ato
│   ├── ids.ts            # Base58 16-byte ids, legacy SHA-1 ids
│   └── ops.ts            # The 23 operations, same signatures as api/*-ops.ts
├── server/               # HTTP server internals
│   ├── errors.ts         # errorMessage / formatError / isClientAbort
│   ├── guards.ts         # installProcessGuards — process never dies on stray errors
│   ├── http.ts           # json / handle / body helpers + CORS headers
│   ├── logger.ts         # Request box, colors, logError
│   ├── mcp-http.ts       # MCP-over-HTTP: stateless transport per request
│   ├── markdown.ts       # escapeHtml + notes markdown → HTML (no dependency)
│   ├── todo-page.ts      # /todo/{id} — shareable web page of one todo
│   └── port.ts           # Port probing
├── settings/             # ~/.config/awesome-things/config.json → process.env
│   ├── schema.ts         # zod schema, env mapping, JSON Schema generator
│   ├── load.ts           # configPath, parse, applyUserConfig (env beats file)
│   └── autoload.ts       # Side-effect import, first line of cli/server/mcp
├── tui/                  # `things watch` — full-screen live view (read-only, no dependency)
│   ├── app.ts            # runWatch: raw mode, alt screen, refresh loop, row-diff repaint
│   ├── source.ts         # createSource, resolveEndpoint: AWESOME_THINGS_MCP_URL, else the local server; --direct
│   ├── view.ts           # Pure frame rendering: state + size + now → lines
│   ├── marks.ts          # Highlights for todos added / done / reopened / edited since last fetch
│   ├── terminal.ts       # Tab title (OSC 0, push/pop) and Rex program status (OSC 7501)
│   ├── folder.ts         # The project of the current folder: git root → `path:` line → folder name
│   ├── keys.ts           # Raw stdin → actions (QWERTY + Russian layout)
│   ├── restart.ts        # Ctrl+R: the same command anew in the same pane, from the files on disk
│   └── text.ts           # Terminal column widths, truncate, wrap, ANSI-aware clip
├── tools/                # Output helpers (formatters, parsers, info, completion)
└── utils/                # applescript, read-gate, auth, create-server, mcp-server, openapi, tunnel
```

## Server Reliability Rules
- **Never touch `err.message` directly** — anything can be thrown (`undefined` included). Use `errorMessage(err)` / `formatError(err)` from `src/server/errors.ts`
- `installProcessGuards()` must be called from `startServer()` / `startMcpServer()`, **not** from an `import.meta.main` block — the CLI imports these modules, so `import.meta.main` is `false` there
- `Bun.serve` always needs an `error()` handler, otherwise Bun prints `error: undefined` and kills the process
- `idleTimeout: 0` — MCP streams and AppleScript calls outlive Bun's 10s default
- `GET /mcp` answers `405` on purpose: in stateless mode a server-initiated SSE stream would hang forever
- **`/todo/{id}` is the shareable link to a todo** — server-rendered HTML. Without the cookie it
  answers `303` to `/auth?next=/todo/{id}`, never a JSON 401: whoever opens it is a browser
- **Everything from Things3 goes through `escapeHtml()`** before it reaches a page, and every
  `next` through `safeNextPath()` — `//host` starts with a slash too and is an open redirect
- **Notes are markdown, rendered by `renderMarkdown()`** — never feed them to a markdown library
  that passes raw HTML through. Links are clickable for any scheme but the `UNSAFE_SCHEMES` in
  `markdown.ts` (`obsidian://`, `things:///` must work), and only `http(s)` gets `target="_blank"`

## Daemon Rules (`awesome-things daemon`)
- **`daemon` with no subcommand is `daemon up`** — `planUp()` in `ops.ts` decides: no plist →
  install, a plist flag passed **or the installed plist differs from what install would write
  now** (older version without the launcher, a gone Cellar path) → reinstall, `/health` already
  answers → **do nothing** (a restart
  would hand the frp domain to a new process), launchd runs it but nothing answers → restart,
  installed and down → start. It then attaches to the logs, except under `--json` or a non-TTY
  stdout. Starting it is still the user's step, never the agent's
- **`install` tells the daemon from a hand-started server by pid** — `portOwner()` in `ops.ts`
  compares the pid `/health` reports with `launchctl print`. Only a manual server blocks the
  install; the daemon itself is reloaded, since a rewritten plist means nothing to a running job
- **`install` is idempotent** — `planInstall()` restarts only when the plist bytes changed. A reload
  is bootout → `waitUntilUnloaded()` → bootstrap → `kickstart` (no `-k`): bootstrapping into a
  half-torn-down job returns `Input/output error`, and `kickstart` bypasses `ThrottleInterval`
- **The token must be pinned into the plist.** A daemonized server that mints a random token has
  nowhere to print it — `install` takes `--token`, `AWESOME_THINGS_TOKEN`, the already-installed
  agent's token, or generates one, and the plist is `chmod 600` because it holds that token
- **launchd gives a job almost no environment** — no PATH, no shell profile. `collectEnvironment()`
  bakes in `PATH` (runtime bin dir first, so `frpc` resolves), `HOME` and the `AWESOME_THINGS_*` /
  `FRP_*` / `NGROK_AUTHTOKEN` vars. Changing a var means re-running `daemon install`
- `KeepAlive.SuccessfulExit = false` is deliberate: `startServer()` exits **0** when the port is
  already held by its own twin, and a plain `KeepAlive` would turn that into a respawn loop
- `ProgramArguments` is `[launcher, process.execPath, realpath(argv[1]), 'server']` — never the
  bare bin, whose shebang and exec bit cannot be relied on after `npm link`
- **Never pin a Homebrew Cellar path** — `stableExecPath()` swaps
  `/opt/homebrew/Cellar/node/<ver>/bin/node` for `/opt/homebrew/bin/node` when it is the same file;
  `brew upgrade` deletes the versioned one and the daemon would stop starting
- **Automation belongs to the launcher, never to bun/node.** macOS grants Apple Events to the
  *responsible process* and children inherit it, so `launcher.ts` builds
  `~/.local/share/awesome-things/awesome-things.app` (CFBundleName `awesome-things`, ad-hoc signed
  as `com.isuvorov.awesome-things`) whose C binary *spawns* the runtime (no exec) and forwards
  signals. Rebuild only when `launcherFingerprint()` changes — every rebuild is a new signature and
  a new permission prompt. Nothing may be written into the bundle after `codesign`
- **The launcher is signed with a Team ID when the keychain has one.** Login Items and the
  Automation prompt take name and icon from the code signature; ad-hoc has no Team ID and shows a
  generic "exec" (confirmed on macOS 27, even with `AssociatedBundleIdentifiers` + `LSUIElement`).
  `findSigningIdentity()` picks Developer ID, then Apple Development; `AWESOME_THINGS_SIGN_IDENTITY`
  (`signIdentity` in config.json) overrides, `-` forces ad-hoc. Never `--options runtime`: hardened
  runtime needs the apple-events entitlement before tccd even prompts
- **The launcher icon** is `assets/AppIcon.icns` (shipped in `files`), regenerated from
  `docs/logo.png` by `bun run build:icon` — the tray with the star, no lettering. It is part of the
  fingerprint, so changing it costs every user one Automation prompt; `lsregister -f` after
  signing registers the bundle, and the launchd plist names it in `AssociatedBundleIdentifiers` —
  without that key Login Items draws the job with the generic "exec" icon
- **Log paths follow the rest of the machine**, not macOS: `~/.local/share/<app>/logs/` like
  `openhealth` and `vibe-manager`, overridable with `AWESOME_THINGS_LOG_DIR` or `XDG_DATA_HOME`.
  Never move them back to `~/Library/Logs` — one place everywhere beats a per-OS convention
- **The log holds events, not the banner** — without a TTY `startServer()` prints `logEvent()`
  lines (`started` with version/pid/URL/auth/config, `tunnel`, `stopped` on SIGTERM/SIGINT with
  exit 143/130 so KeepAlive still restarts a killed job). The banner with token and MCP configs is
  terminal-only — never write the token into a log file
- **Logs are the only UI**: launchd redirects stdout/stderr to `~/.local/share/awesome-things/logs/`,
  `logger.ts` prints unboxed lines when stdout is not a TTY, and `daemon logs -f` tails with `-F`
  so following survives the 10 MB rotation
- **`useColor` is not `isInteractive`** — no TTY means no cursor tricks, but the log file is read
  back through `tail`, so colour stays. `install` bakes `FORCE_COLOR=1` into the plist (`--no-color`
  opts out), and `NO_COLOR` always wins
- **`-f` is the global alias for `--format`.** yargs feeds its default `'pretty'` into any `follow`
  option sharing that alias, so `daemon logs` would tail forever — `wantsFollow()` accepts only
  literal `true`
- `daemon status` distinguishes *launchd runs it* (`launchctl print`) from *it answers*
  (`probePort` → `/health`); both are needed, either one alone lies

## Cloud Backend Rules (`src/cloud/`)
- **`AWESOME_THINGS_BACKEND=applescript|cloud`**, unset → AppleScript on macOS, cloud elsewhere.
  Every exported op in `src/api/*-ops.ts` starts with `const cloud = await cloudOps(); if (cloud)
  return cloud.<op>(args)` — a new op needs that line **and** a twin in `cloud/ops.ts`, or the
  cloud silently runs AppleScript. `cloudOps()` is a lazy `import()`: the AppleScript path never
  loads the cloud client
- **The protocol is unofficial** (reverse-engineered by nicolai86 → arthursoares/things-cloud-sdk →
  wbopan/things-cloud-mcp, all MIT). Wire names are two-letter: `tt` title, `nt` note, `ss` status
  (0/2 canceled/3 completed), `st` start (0 Inbox, 1 Anytime/Today, 2 Someday/Upcoming), `sr`/`tir`
  "When" day, `sb=1` Evening, `dd` deadline, `ato` reminder seconds, `tr` trash, `pr`/`agr`/`ar`
  project/heading/area, `tg` tags. **`rmd` is NOT a reminder** (repeater migration date)
- **Days are UTC midnight of the calendar day**; "today" comes from the process clock, so a
  container needs `TZ` matching the user's Things apps (the Dockerfile installs `tzdata`)
- **Fail closed:** an unknown record kind or a log schema above `SUPPORTED_SCHEMA` (301) stops the
  sync — a write built on a misread account is worse than an error. Only `Settings*` and the Mail to
  Things queue (`Command`, `Command3`) are skipped on purpose
- **Writes:** `session.write(build)` runs `build` on a fresh state, dry-applies the events to a
  copy, commits on top of the known head. `409` → sync and **rebuild** (max 3). A lost or garbled
  answer is `CommitUncertainError` → read the log and look for the events; **never resend blindly**
- **Everything for one account runs through `serialize()`** — cursor and state must move together
- Deleting = `tr: true` (Trash), never `t: 2` on a task. Checklists, Evening and reminders are
  native here — no `AWESOME_THINGS_URL_TOKEN`
- **List membership and order copy AppleScript, not the app's look** — see the table in
  docs/guideline.md. Someday holds projects too; a someday todo inside a project is in *no* list.
  Any rule change goes through `bun run test:readonly`, which diffs both backends on a real account
- Names resolve like `resolveProjectId`: exact case → any case → id; several → `AmbiguousError`.
  Two **open** todos with one name are ambiguous too (AppleScript would take the first)
- The cache (`cache.ts`) holds every todo of the account: `0600`, atomic rename, keyed by a hash
  of the email. In Docker `XDG_DATA_HOME=/data` on a volume, or each start re-downloads the history
- **Real verification is a CLI call, not a server:** `bun run test:readonly`
  (`scripts/cloud-check.ts`) reads every list, project, area and tag from the account in `.env`
  and, on macOS, diffs them against AppleScript — it must only ever call read ops. Writes:
  `AWESOME_THINGS_BACKEND=cloud bun run src/cli.ts add ...` with the account in env. It writes to
  the **real** account — scratch objects named `__mvp-check-*`, deleted afterwards
- `Dockerfile` / `docker-compose.yml` start the server — building and running them is the
  user's step, like any server. Compose refuses to start without `AWESOME_THINGS_TOKEN`: without a
  TTY no banner is printed, so a generated token would be unknowable

## Live View Rules (`things watch`, `src/tui/`)
- **Read-only.** No key in the view may change Things3 — it watches an agent's work, it does not
  compete with it
- **`AWESOME_THINGS_MCP_URL` + `AWESOME_THINGS_MCP_TOKEN` set → `watch` reads from that server**
  (the user's is on mercury, Things Cloud, no `osascript`). It gets its own token only. Never add a
  silent fallback to the local server: that brings the polling back unnoticed. Bare `--server` = local
- **Without it reads through the local server**, never Things3 directly: a terminal has no
  Automation access (`-1743`), the daemon's launcher does. `--direct` is the opt-out. **Port and token are the daemon's**, not the shell's:
  launchd gives it no shell env, so it serves on the plist / config-file values. Port: plist →
  file → `defaultPort`. Tokens: plist → file → `AWESOME_THINGS_TOKEN`, a 401 tries the next one
  (the shell token once differed and everything was `Unauthorized`). These go **only to
  localhost**, never to a typed `--server`. `watch` never starts the server itself
- The agent sandbox cannot read the plist or `~/.config` — `daemon status` there shows the
  default port 32123 even when the daemon serves elsewhere. Find the real port with
  `lsof -nP -a -p <pid> -iTCP` on the server pid from `ps`
- **`👑` and `#now` are a contract** with agents that keep their plan in Things3 (skill
  `life:agent-plan`, `save-things`, studio rules §10 in `axxxdev/index`, area *AI Space*):
  `👑` = waits for the owner → top block with its note (`you` is accepted as the old spelling),
  `now` = the agent's current step → `▶`. Renaming either breaks every agent prompt using them
- **A When after today = put off** (`isLater()`): the todo, 👑 included, goes to the *later* block and
  out of the header count, tab title and Rex status until that day. Needs `when` in the lists, so the
  server `watch` reads from must be updated too (mercury: version in `axxxdev/devops-things3`).
  A When of today or earlier = in Today (`isInToday()`): a yellow `☀` before the name, none in the
  Today list itself. This Evening = `☾`, from `TodoItem.evening`
- **Someday = put off without a day** (`isSomeday()`, `TodoItem.someday`): own block, `◌`, out of `open`,
  the tab title and the Rex status. `when` is '' for it as for Anytime — never guess it from `when`.
  Things Cloud only; AppleScript cannot tell it inside a project
- **Every state looks like itself**: a new one goes into `view.ts`, `formatters.ts` (`stateIcon()`),
  `todo-page.ts` and `openapi.ts` together. `canceled` is not `done`: counted apart everywhere
- **A todo's name is coloured by its state** (`nameColor()`): 👑 bold white, `now` bold yellow, to do
  cyan, put off gray, done dim. No other cyan text in the body, and no yellow for a routine `updating…` — only the
  first `loading…` is yellow
- **Keep your own plan there too**: this repo's agent works in project `awesome-things` (area
  *AI Space*, notes hold `path: ~/projects/isuvorov-awesome-things`) — `#now` on the current
  step, `👑` only on what really waits for the user
- **This repo's agent owns the task-keeping process**: `watch`, the skill `life:agent-plan`
  (lifemanagers/skills) and §10 of the studio rules change together, by this agent, in one go
- **`watch` with no arguments = the projects of the folder** (`folder.ts`): open projects whose
  `path:` lines point at cwd or below, else the nearest bound folder above (up to the git root),
  else a project named like the repo folder in *AI Space*. **One project = one work, not one
  folder**: `path:` is not unique (a life manager binds many works to one folder) and a project
  may carry several. The `path:` line is the contract with `life:agent-plan` and studio rules §10
  — change it in all three or none
- **The rule under the header names the folder `watch` runs in** (`headerRule()`), projects only:
  dim when the title is that folder's name, bright when not. It costs no row — the owner's pane is
  about 12 rows high; a long path loses its start, never the folder name
- **Ctrl+R restarts the program in its pane** (`restart.ts`, `process.execve`, same pid): a pane lives for
  days while `lib/` is rebuilt. It drops the variables the config file set, or the new process would
  never see an edit of the file. Import it before the view starts: by then a new build may have
  removed the old chunks. Cmd+R never arrives — Rex has it for *Refresh Sessions*
- **Fetches never overlap**: the next one is scheduled when the previous one ends (`setTimeout`
  chain, never `setInterval`), and `r` during a fetch is a no-op
- **A failed fetch keeps the last list on screen**; the error goes to the status line, which is
  otherwise empty on purpose — the owner asked for no clock, no counters and no light while all is well.
  Completed todos leave the view an hour after they were done (`c` / `--done` show all, a pipe prints
  all). That needs `completedAt` in the lists: with an older server they are all hidden — update it too
- **`view.ts` stays pure** — all layout lives there and is asserted on in `tests/tui.test.ts`;
  `app.ts` only paints. Widths come from `text.ts` (the bin runs on Node, no `Bun.stringWidth`)
- Every line is cut with `clip()` to the pane width; autowrap is off while the view runs.
  `clip()` knows OSC 8 hyperlinks: they cost no columns and a cut closes an open one — an unclosed
  link makes every following row clickable. A pipe never gets links (`state.links` stays false)
- **The tab is part of the view**: `terminal.ts` names it (`TAB_ICONS`, first that fits: `▶️` a todo is
  `now`, `👑` one waits for the owner, `📋` open but nobody is on it or no project yet, `✅` nothing open today;
  `· N for you: <first todo>` follows the title under `▶️` too — the owner wants work in progress to lead)
  and reports 👑 todos to Rex as OSC 7501 `blocked`, unless a todo is `now`. Write only on change, restore on every way
  out, never into a pipe. There is no escape sequence for a tab icon — do not promise one
- The user's terminal is **Rex** (Superlogical, libghostty, `TERM_PROGRAM=rex`). Its docs:
  superlogical.com/rex/docs — program status, `rex` CLI, Lua; exact Lua types: github.com/donofriov/rex-luals.
  The app bundle and `rex` binary are unreadable from the sandbox, and **opening a pane for the user
  is not ours to do** — it would run a process outside the box through the Rex server
- **`awesome-things rex`** (`tools/rex.ts`) prints the init.lua block: action `awesome_things_watch`
  + Cmd+Alt+W → `rex.session.new_split` with `awesome-things watch`. The `cwd` option is mandatory —
  without it Rex starts the terminal in `~`; it comes from `rex.exec.session({"pwd"}, {block})`, the
  folder of the program in the pane. `tests/rex.test.ts` runs it in LuaJIT against a fake `rex`
- Links in notes come from `findUrls()` in `server/markdown.ts` — one definition of "a link" and
  of the unsafe schemes for the web page and the terminal. Never a second regex in `tui/`
- The terminal must be restored on every way out: `q`, Ctrl+C (raw mode: `\x03` byte), SIGTERM,
  SIGHUP, `process.exit`
- No TTY on either end → print one frame and exit; that is the only mode testable from bash
- **The agent sandbox denies `openpty`** — the interactive mode cannot be run here (not even via
  `script`). Cover it with `runWatch` on fake streams and hand the real run to the user

## Tab Completion Rules (`awesome-things completion`)
- yargs answers `--get-yargs-completions` (registered hidden as `yargs-completion`); the visible
  `completion` command prints **our** script (`tools/completion.ts`), because yargs' own registers
  one name and `things` / `thi` are what gets typed. `BIN_NAMES` must match `bin` in package.json
- **macOS bash is 3.2: no `mapfile`** — yargs' bash template fails there. Keep the bash script
  plain word splitting, and verify by running `_awesome_things_completions` in `/bin/bash`
- `cleanCompletions()` drops the `--a` form yargs gives one-letter aliases
- **`--fpath`** prints a pure completion file (`#compdef` + function body) for a `$fpath` dir. That
  is the way for oh-my-zsh setups (the user's: `~/bash/bash/zfunc`, filled before oh-my-zsh runs
  `compinit`) — the sourced script would call `compinit` a second time. Verify with
  `zsh -f -c 'fpath=(dir $fpath); compinit -D -u; print $_comps[things]'`
- Installing it means writing `~/.zshrc` — the user's step; the sandbox cannot write there

## Config File Rules
- **`~/.config/awesome-things/config.json` is just another source of env vars.** `applyUserConfig()`
  copies it into `process.env`, never over a variable already set: flag > env > file > default.
  New settings go into `src/settings/schema.ts` *and* `toEnvironment()`; code keeps reading env
- `import './settings/autoload.js'` must stay the **first import** of `cli.ts`, `server.ts`,
  `mcp.ts` — `config.ts` computes `defaultPort` at import time. Never import it from `api.ts`:
  a library must not read `~/.config` or exit on a bad file
- `config.schema.json` (repo root, shipped to npm, served by unpkg) is generated:
  `bun run build:schema` after any schema change — a test fails if it is stale
- `daemon install` keeps keys that came from the file **out of the plist**, so editing the file
  plus `daemon restart` is enough; only flags and shell env get frozen
- **Comment keys:** `_x`, `__x`, `//` are stripped by `stripCommentKeys()` before validation, and
  `config.schema.json` allows them via `patternProperties`. Every other unknown key stays an error
- Tests never see the developer's config: `tests/preload.ts` (bunfig `preload`) points
  `AWESOME_THINGS_CONFIG` at a missing file
- **Tests never see a real Things Cloud account either**: Bun loads `.env` into `bun test`, so the
  preload pins `AWESOME_THINGS_BACKEND=applescript` and deletes the `AWESOME_THINGS_CLOUD_*` vars.
  Without that, a shell with the cloud backend selected made `api.test.ts` commit "Buy milk" for real
- `test:unit` globs `tests/[!s]*.test.ts` — a test file starting with `s` silently never runs

## Key Architecture
- **23 tools** for managing Things3: todos, projects, tags, areas, move/remove/delete
- **Two backends:** AppleScript (the only local interface to Things3 on macOS) and Things Cloud
  (`src/cloud/`, no Mac needed) — same operations, same results
- **4 interfaces**: JS/TS API (`api.ts`), MCP server (`mcp.ts`), CLI (`cli.ts`, incl. the
  `watch` live view), HTTP API (`server.ts`)
- Todos/projects are addressed by **id or name**; todo ops also take `ids` for batches
- Zod schemas validate all inputs

## osascript Rules (`src/utils/read-gate.ts`)
- **Every `osascript` costs WindowServer Mach ports, and running out kills the login session** — it
  happened on 2026-12-26 at ~1.4 launches a second. Never poll Things3 through AppleScript without a
  limit that holds for any number of clients
- **A script that changes nothing is called as `execute(script, { read: true })`** — that is what
  puts it behind the gate (cache 3s, budget 60 + one per 5s). A new read op without the flag is
  unlimited and also wipes the cache on every call. **Never pass the flag for a write**: it would be
  skipped when the same script ran a moment ago
- Do not reproduce the leak on the user's Mac by launching `osascript` in bulk

## Todo Semantics Rules
- **Completing is not deleting.** `complete_todo` → Logbook as *done*; `cancel_todo` → Logbook as
  *cancelled*; `delete_todo` → Trash (`move ... to list "Trash"`). Never use complete to get rid of
  a todo — the Logbook then claims work nobody did
- **Never address a project by `project "X"` when reading it** — AppleScript matches names
  case-insensitively and takes the first hit. `resolveProjectId()` (exact case → any case → id)
  turns the name into an id; two candidates are an `AmbiguousError` listing them
- Every todo operation takes `ids: string[]`; `runBatch` (`src/api/batch.ts`) runs them sequentially
  and reports per-id failures instead of aborting
- Evening, reminder times (`when` with `@HH:MM`) and checklists only exist in the Things URL scheme
  and need `AWESOME_THINGS_URL_TOKEN` — see `src/api/url-scheme.ts`
- **Not supported by the AppleScript backend**: `repeat` / recurring todos, and headings inside a
  project — neither AppleScript nor the URL scheme exposes them. Things Cloud does carry both
  (`rr`, `tp=2`), but the ops do not write them yet: a repeating template is read-only and shows
  only in Upcoming, on its next day, as AppleScript does
- AppleScript needs Things3 running **and** Automation permission for the host process; sandboxed
  environments fail with -2741 and cannot be used to verify Things3 behaviour

## Dependencies
- `@modelcontextprotocol/sdk` — MCP protocol for AI integrations
- Things Cloud client — no dependency, `fetch` + `node:crypto` only
- `yargs` — CLI framework
- `zod` — input validation

## Testing
- Framework: `bun:test` (describe, test, expect)
- Run with: `bun run test:unit` -> `bun test`
- Unit tests cover pure functions (applescript helpers, zod schemas)
- Integration tests require macOS + Things3 running

## More Info
- Full guideline available at [docs/guideline.md](docs/guideline.md)
- Shared memory across agents and subscriptions: [MEMORY.md](MEMORY.md) — use this instead of internal auto-memory
