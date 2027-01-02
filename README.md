# 📋 awesome-things

[![LSK.js](https://github.com/lskjs/presets/raw/main/docs/badge.svg)](https://github.com/lskjs)
[![NPM version](https://badgen.net/npm/v/awesome-things)](https://www.npmjs.com/package/awesome-things)
[![NPM downloads](https://badgen.net/npm/dt/awesome-things)](https://www.npmjs.com/package/awesome-things)
[![Have TypeScript types](https://badgen.net/npm/types/awesome-things)](https://www.npmjs.com/package/awesome-things)
[![Package size](https://img.shields.io/npm/unpacked-size/awesome-things?label=size&color=blue)](https://www.npmjs.com/package/awesome-things)
[![Platform](https://img.shields.io/badge/platform-macOS-lightgrey.svg?logo=apple&logoColor=white)](#limitations)
[![License](https://badgen.net/github/license/isuvorov/awesome-things)](https://github.com/isuvorov/awesome-things/blob/main/LICENSE)
[![Write us in Telegram](https://img.shields.io/badge/write%20us-0088CC?logo=telegram&logoColor=white)](https://t.me/isuvorov)

<div align="center">
  <h3><p><strong>📋 Awesome swiss knife for Things3 — MCP server, CLI, HTTP API & JS/TS API for macOS 📋</strong></p></h3>
</div>

<img src="https://raw.githubusercontent.com/isuvorov/awesome-things/main/docs/logo.png" align="right" width="200" height="200" alt="awesome-things logo" />

**🤖 MCP server** — connect ChatGPT, Claude & Cursor to manage your tasks <br/>
**⚙️ CLI** — automate from the terminal, cron jobs & pipelines (`thi`, `things`) <br/>
**👀 Live view** — `things watch` keeps a project on screen in a terminal pane, refreshed every 5s <br/>
**🌐 HTTP REST API** — build your own frontend; OpenAPI spec + Swagger UI included <br/>
**📦 JS/TS API** — use Things3 as a fully-typed library <br/>
**🔗 Built-in tunnels** — expose your Mac via localtunnel, ngrok or frp <br/>
**🔐 Bearer-token auth** — protect remote access out of the box <br/>
**✅ 23 operations** — todos, projects, tags, areas, move, delete & batch <br/>
**🍏 AppleScript-native** — talks to Things3 directly, validated with Zod <br/>
**☁️ No Mac required** — Things Cloud backend for Linux, Docker and servers <br/>

---

## Installation

```bash
# Library / programmatic use
npm install awesome-things
yarn add awesome-things
pnpm add awesome-things
bun add awesome-things
```

```bash
# Global CLI — exposes the `awesome-things`, `things` and `thi` binaries
npm install -g awesome-things
```

Or run any command on demand without installing:

```bash
npx awesome-things <command>
```

---

## Basic Usage

Expose Things3 to a remote AI client (ChatGPT, Claude) in one command:

```bash
npx awesome-things server --tunnel

#  ➜  MCP: https://my-awesome-things3-mcp.loca.lt/mcp/auth/uvhSdaAsd1qmtAnHa895bcjwTAnBxw
```

1. Run the command in your terminal and copy the printed MCP URL.
2. Paste the URL into your AI client (ChatGPT, Claude, …).
3. Ask the agent to manage your tasks.

**What the AI can do once connected:**

- Create a todo "Buy groceries" in Today
- Show all todos for today
- Complete "Buy groceries"
- Search for todos with "meeting"
- Create project "Q1 Planning" in area "Work"

---

## Usage

### As an MCP server

**Local (stdio)** — add to your MCP client configuration:

```json
{
  "mcpServers": {
    "things3": {
      "command": "npx -y awesome-things mcp"
    }
  }
}
```

**Remote (HTTP over a tunnel)** — point your client at the URL printed by `server --tunnel`:

```json
{
  "mcpServers": {
    "things3": {
      "type": "http",
      "url": "https://my-awesome-things3-mcp.loca.lt/mcp/auth/uvhSdaAsd1qmtAnHa895bcjwTAnBxw"
    }
  }
}
```

<details>
<summary><strong>Client-specific config paths</strong></summary>

**ChatGPT** — [Settings → Beta Features](https://help.openai.com/en/articles/12584461-developer-mode-and-mcp-apps-in-chatgpt-beta), enable "Developer Mode" and "MCP apps", then add the server in the UI (no file editing).

**Claude Desktop** — `~/Library/Application Support/Claude/claude_desktop_config.json`

**Claude Code** — `.claude/settings.json` (project) or `~/.claude/settings.json` (global)

**Cursor** — `.cursor/mcp.json` (project) or `~/.cursor/mcp.json` (global)

</details>

### As a CLI

> Install globally (`npm i -g awesome-things`) to avoid the `npx` startup delay.
> `thi` and `things` are aliases for `awesome-things`.

```bash
thi list today
thi add "Buy milk" --list today
thi done "Buy cheese"
thi search "report"
thi info                # which build is running, and where it came from
```

Global flags: `--json` for machine-readable output, `--format pretty|table|plain` (`-f`) for the rendering style.

**Tab completion** — commands, flags and choices for `awesome-things`, `things` and `thi` (zsh or
bash, picked from `$SHELL`), then open a new tab:

```bash
awesome-things completion >> ~/.zshrc                       # sourced, after compinit
awesome-things completion --fpath > ~/.zfunc/_awesome-things # a file in a $fpath directory
```

With oh-my-zsh (or any setup that fills `fpath` and runs `compinit` later) use `--fpath`: the file is
picked up by that `compinit`, nothing runs at shell start and nothing runs `compinit` twice.

<details>
<summary><strong>All CLI commands</strong></summary>

```bash
# Create a todo
things add "Buy milk"
things add "Submit report" --notes "Q1" --due 2026-03-01 --tags work urgent --list today
things add "Sand the stool" --when 2026-09-12          # Things' "When", not the deadline
things add "Call the bank" --when tomorrow
things add "Standup" --when 2026-09-12@11:00           # with a time = phone notification
things add "Fix leak" --area Home
things add "Plan sprint" --project "Q1 Planning"

# List todos (inbox | today | anytime | upcoming | someday | logbook)
things list              # today (default)
things list inbox
things list today --status open

# Finish a todo — three different things (by name or --id)
things done "Buy milk"                  # done      → Logbook, as completed
things cancel "Buy milk"                # cancelled → Logbook, will not happen
things rm "Buy milk"                    # deleted   → Trash (alias: things trash)

# Batch: the same operation over several ids in one go
things rm --ids ABC123 DEF456 GHI789
things done --ids ABC123 DEF456

# Update a todo
things update "Submit report" --new-name "Submit Q1 report"
things update "Submit report" --new-due 2026-03-15
things update "Submit report" --new-due none      # clear the deadline
things update "Submit report" --new-when 2026-09-12       # YYYY-MM-DD[@HH:MM] | today | tomorrow | evening
things update "Submit report" --new-when none            # clear the When date
things update --ids ABC123 DEF456 --new-tags work        # same update, several todos

# Checklists (need AWESOME_THINGS_URL_TOKEN)
things add "Pack" --checklist Passport Tickets Charger
things update "Pack" --new-checklist Passport Tickets

# Search
things search "report"

# Projects
things project add "Q1 Planning" --area Work
things project add "Trip" --todo "Book flight" --todo "Pack"   # project + its todos in one call
things project update "Q1 Planning" --new-notes "See https://example.com/roadmap"
things project list
things project todos "Q1 Planning"
things project rm "Q1 Planning"          # project + its todos → Trash

# Tags & areas
things tags
things areas
things areas add Singularity             # an existing area with this exact name is reused
things area Work                         # todos sitting directly in an area (no project)

# Move (destination: inbox | today | evening | anytime | upcoming | someday)
things move todo "Buy milk" today
things move todo-to-project "Submit report" "Q1 Planning"
things move todo-to-area "Submit report" Work
things move project-to-area "Q1 Planning" Work

# Remove associations
things remove todo-from-project "Submit report"
things remove project-from-area "Q1 Planning"

# Environment info — version, which binary is actually running, where it came from
things info
things info --json
```

</details>

### As a live view in a terminal pane

`things watch` takes over the terminal and keeps one project, area or list on screen, refreshing
it every 5 seconds — put it in a split pane next to an AI agent and watch its todos appear and
get ticked off. It only reads: nothing you press there changes Things3.

```bash
things watch                       # the project of this folder (see below)
things watch "My Project"          # a project, by name or id (alias: things tui)
things watch --list today          # any list: inbox | today | anytime | upcoming | someday | logbook
things watch --tag 👑              # everything waiting for you, across every project
things watch --area Work           # todos sitting directly in an area
things watch "My Project" -i 2     # refresh every 2s (-i 0: only when you press r)
things watch "My Project" --server https://my.domain   # another server
things watch "My Project" --server # the local server, even with AWESOME_THINGS_MCP_URL set
things watch "My Project" --direct # no server: call Things3 from this terminal
```

```
▸ My Project       4 open · 2 for you · 1 done
── ~/projects/my-repo ────────────────────────   ← the folder watch runs in
── waiting for you · 2 ───────────────────────
 ♛ Pick the logo variant                      ← tagged 👑: the owner's move
   A — the tray, B — the star; answer in chat ← its note, always shown
 ♛ ☀ Order the disk                           ← it is in your Today
 
 ▶ Render the frame without flicker           ← tagged #now: what the agent does
   ⚑ 2026-12-20
▍○ Write the tests                            ← just added by the agent
   ↗ github.com/me/repo/pull/7                ← a link from its notes, Cmd+click
 
── later · 1 ─────────────────────────────────
 ♛ Approve the invoice                        ← 👑 put off: its When is Wednesday
   ◷ Wed 2026-12-30

── someday · 1 ───────────────────────────────
 ◌ Rent a server                              ← decided to do, not now: no day

── done in the last hour · 1 ─────────────────
▍✓ Parse the keys                             ← just ticked off, gone in an hour
   r refresh  ^R reload  c done  n notes  q quit
```

**Next to an agent:** connect the agent to Things3 over MCP (see above), tell it to keep its plan
as todos in one project, and run `things watch` in a split pane beside it — Rex, iTerm, Ghostty,
Warp, tmux, anything. The pane follows the agent as it adds todos and completes them.

**One command for every tab.** With no arguments `watch` shows the projects bound to the folder it
runs in — by a line `path: ~/projects/my-repo` in a project's notes (any area):

- every open project bound to this folder or below it — a life manager that runs several works
  from one folder shows them all, one block per project, the 👑 ones on top;
- else the projects bound to the nearest folder above, up to the git root;
- else a project in the *AI Space* area named exactly like the repo folder.

The line under the header names the folder `watch` runs in: dim when the project is called the same,
bright when it is not — then the name alone does not tell which repo this is.

One project is one *work*, not one folder: a project can carry several `path:` lines (the folder the
agent works in, the repo with the code), and one folder can have many projects. No project yet — the
pane says so and keeps looking, so it can be opened before the agent starts. Agents following the
`life:agent-plan` skill write the `path:` lines themselves.

Two tags turn the plan into a conversation. **`👑`** (the crown) — the todo waits for you: it goes
to a *waiting for you* block at the very top, with the first line of its notes, and the header
counts it. Filter Things3 by the 👑 tag, or run `things watch --tag 👑`, and you see everything
every agent waits for, across all projects (`you` still works as the old spelling).
Not today? Give the todo a *When*: until that day it sits in the *later* block — out of *waiting for
you*, the counter and the tab title — and on the day it comes back by itself. No day at all? Move it to
*Someday*: it waits in a block of its own, drawn with the dashed `◌`, until you move it back. An open
todo that is in your Today has a `☀` in front of its name, in This Evening a `☾`.

The header says `open` only for what can be done now. What is put off is counted apart (`1 later`,
`1 someday`), and so is `canceled` — dropped is not done. In a narrow pane those give way to the title:
the blocks below say them anyway.
**`#now`** — the step the agent is on, drawn with `▶`. Both match in any case and disappear from
the tag line, since the icon already says it; once a todo is done they mean nothing.

| Key | |
|---|---|
| `r` / `F5` / `Enter` | Refresh now |
| `Ctrl+R` | Reload the program itself in the same pane — after an update, a rebuild or an edit of `config.json` |
| `↑` `↓` / `j` `k`, `PgUp` `PgDn` / `Space` `b`, `g` `G` | Scroll |
| `c` | Show every completed todo / only those of the last hour (`--done` starts with all) |
| `n` | Show / hide the first line of notes (`--notes` starts shown) |
| `q` / `Ctrl+C` | Quit |

**Clickable** (Cmd+click in iTerm2, Ghostty, WezTerm, kitty): a todo's circle or name opens it in
Things3, the title opens the project, and every link in a todo's notes gets its own `↗ host/path`
line — a PR, a doc, an `obsidian://` note. `--no-links` turns them off for a terminal that prints
them as junk; a pipe never gets them.

**The tab names itself**, visible while you are not looking at it — the first that fits:

| Tab | Means |
|---|---|
| `▶️ My Project` | the agent is working: a todo is tagged `now`; what waits for you is still named: `▶️ My Project · 1 for you: Pick a logo` |
| `👑 My Project · 1 for you: Pick a logo` | a 👑 todo waits for you (the first one by name) and nobody is working |
| `📋 My Project` | todos are open, nobody is on them — or the folder has no project yet |
| `✅ My Project` | nothing open; what is put off to a later day or to Someday does not count |

In [Rex](https://www.superlogical.com/rex) the same 👑
todos also go out through its Program Status Protocol, so Rex marks the tab and the session picker
as *blocked* until they are done or the agent is working again. The old title comes back on exit; `--no-title` leaves the tab
alone. (No terminal has an escape sequence for a tab *icon* — Claude Code's `✳` is a character in
the title too.)

**One key in Rex.** `awesome-things rex` prints an `init.lua` block: **Cmd+Alt+W** (or *Things plan
of this folder* in the command palette) splits the current pane and runs `awesome-things watch` on the
right, in the folder of the program running there — next to an agent, that agent's plan:

```bash
mkdir -p ~/.config/rex && awesome-things rex >> ~/.config/rex/init.lua && rex config reload
```

**Colours are states:** bold white waits for you, bold yellow is in progress, cyan is still to do,
gray is put off, dim is done.

Keys work on a Russian layout too (`к` refreshes, `й` quits). A todo that was just added, completed or
edited gets a coloured bar on the left for 30 seconds; overdue deadlines are red, today's
yellow. Fetches never overlap, and a failed one keeps the last list on screen with a red `✗` and the
error in the bottom row until the next success. While all is well that row says nothing. Piped
(`things watch | cat`) it prints one frame, completed todos included, and exits.

With `AWESOME_THINGS_MCP_URL` set (`https://things.example.com/mcp`, token in
`AWESOME_THINGS_MCP_TOKEN`) it reads from that server — the one your agents already use. If that
one runs on Things Cloud, watching costs your Mac nothing.

Otherwise it reads through the local server (`things daemon`), not Things3 itself: the server already has
Automation access, so the terminal needs none. Port and token are the daemon's own, found without
asking: port from the daemon's plist, then the config file; tokens from the plist, the config file
and `AWESOME_THINGS_TOKEN`, tried in that order until one is accepted (`--token` replaces them).
Those tokens only ever go to localhost. If the server is down the view says so and picks it up once
it is back. `--direct` skips the server; on macOS the terminal then needs Automation access to
Things3 itself (otherwise: `-1743`).

### As an HTTP REST API

```bash
things server                      # default port 32123, random Bearer token printed on startup
things server --no-token           # disable auth (local use)
things server --port 8080          # custom port
```

The server also serves a home page at `/`, **a shareable page for every todo at `/todo/{id}`** (opens the sign-in form first if the browser has no session), a health check at `/health`, **Swagger UI at `/api`**, and the raw OpenAPI spec at `/api/openapi.json`.

<details>
<summary><strong>Endpoints</strong></summary>

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/todos?list=today&status=open` | List todos |
| `POST` | `/api/todos` | Create todo |
| `PUT` | `/api/todos` | Update todo |
| `POST` | `/api/todos/complete` | Complete todo |
| `POST` | `/api/todos/cancel` | Cancel todo |
| `POST` | `/api/todos/delete` | Delete todo (→ Trash) |
| `GET` | `/api/todos/search?q=...` | Search todos |
| `GET` | `/api/todos/{id}` | One todo with all its fields |
| `GET` | `/todo/{id}` | Web page of one todo — the link to share |
| `GET` | `/api/projects?area=...` | List projects (with area and tags) |
| `POST` | `/api/projects` | Create project |
| `POST` | `/api/projects/delete` | Delete project (→ Trash) |
| `GET` | `/api/projects/:name/todos?id=...` | Project todos — by name or id; a shared name is a 409 |
| `GET` | `/api/tags` | All tags |
| `GET` | `/api/areas` | All areas |
| `POST` | `/api/areas` | Create area (`{ name }`; an exact-name match is returned) |
| `GET` | `/api/areas/:name/todos` | Todos directly in an area |
| `POST` | `/api/move/todo` | Move todo to list |
| `POST` | `/api/move/todo-to-project` | Move todo to project |
| `POST` | `/api/move/todo-to-area` | Move todo to area |
| `POST` | `/api/move/project-to-area` | Move project to area |
| `POST` | `/api/remove/todo-from-project` | Remove from project |
| `POST` | `/api/remove/project-from-area` | Remove from area |
| `GET` | `/mcp`, `/mcp/auth/{token}` | MCP-over-HTTP transport |

</details>

```bash
curl http://localhost:32123/api/todos?list=today

curl -X POST http://localhost:32123/api/todos \
  -H "Content-Type: application/json" \
  -d '{"name": "Buy milk", "list": "today"}'

curl "http://localhost:32123/api/todos/search?q=report"

# When auth is enabled, pass the printed token:
curl http://localhost:32123/api/tags -H "Authorization: Bearer <token>"
```

### As a background daemon

`things server` dies with its terminal. `things daemon` installs the same server as a **launchd
user agent**: it starts at login, restarts itself after a crash, and writes both streams to log
files you can tail at any time.

```bash
things daemon install              # write the agent, start it, print URL + token
things daemon install --port 8080 --tunnel frp --domain things.example.com
things daemon install --no-start   # only write the plist
things daemon status               # running? healthy? which pid, which token
things daemon restart              # pick up a new build
things daemon stop                 # stop without uninstalling
things daemon uninstall            # stop and remove the agent (--purge also drops the logs)
```

The log holds events, not the startup banner: one `started` line (version, pid, URL, auth,
config file), `tunnel` when one opens, `stopped` on SIGTERM, then a line per request. The token
and the MCP client configs are only printed to a terminal.

**Watching it work** — the daemon has no terminal, so the logs are the way in:

```bash
things daemon logs                 # last 50 lines of both streams
things daemon logs -f              # follow live (Ctrl+C to stop)
things daemon logs -f --err        # only errors
things daemon logs -n 200 --out    # last 200 request lines
things daemon logs --clear         # truncate both files
```

| What | Where |
|---|---|
| Agent | `~/Library/LaunchAgents/com.isuvorov.awesome-things.plist` (mode `600`) |
| Requests | `~/.local/share/awesome-things/logs/server.log` |
| Errors | `~/.local/share/awesome-things/logs/server.error.log` |
| Health | `curl http://localhost:32123/health` |

Notes:

- The bearer token is **pinned into the agent** at install time (taken from `--token`,
  `AWESOME_THINGS_TOKEN`, the previously installed agent, or generated). A daemonized server
  cannot print a fresh random token anywhere you would see it.
- `install` is safe to repeat: with the same flags and environment the plist comes out
  identical and the running daemon is left alone. Only a real change restarts it.
- launchd starts a job with an almost empty environment. `install` bakes in `PATH`, `HOME` and
  every `AWESOME_THINGS_*` / `FRP_*` / `NGROK_AUTHTOKEN` variable from the shell you ran it in —
  change one of them and run `things daemon install` again.
- **Automation is granted to `awesome-things`, not to bun or node.** The daemon runs through a
  tiny launcher app (`~/.local/share/awesome-things/awesome-things.app`, built and signed on
  install), so macOS asks "awesome-things wants to control Things3" and the permission covers
  this app only — never every script on your runtime. Allow it on the first Things3 call; it is
  listed under System Settings → Privacy & Security → Automation. Building it needs the Command
  Line Tools (`xcode-select --install`); `--no-launcher` skips it.
- **The icon in Login Items needs a real certificate.** macOS takes a background item's name and
  icon from its code signature, and an ad-hoc signature has none of that — the item shows as a
  generic "exec". If your keychain has a *Developer ID Application* or *Apple Development*
  certificate (the latter is free: sign in to Xcode with your Apple ID), `install` signs the
  launcher with it automatically. Pick one with `AWESOME_THINGS_SIGN_IDENTITY` (SHA-1 or part of the
  name), or `-` for ad-hoc.
- Logs are rotated to `.1` on install/restart once they pass 10 MB — launchd rotates nothing itself.
- macOS only; on other platforms the command refuses instead of pretending.

### Without a Mac (Things Cloud, Docker)

The cloud backend talks to Things Cloud — the sync server behind every Things app — instead of the
Things3 app, so the same 23 operations run on Linux, in Docker or on a VPS. Changes show up on your
Mac, iPhone and iPad within seconds.

```bash
AWESOME_THINGS_BACKEND=cloud \
AWESOME_THINGS_CLOUD_EMAIL=you@example.com \
AWESOME_THINGS_CLOUD_PASSWORD=… \
npx awesome-things list today
```

With Docker, put `AWESOME_THINGS_CLOUD_EMAIL`, `AWESOME_THINGS_CLOUD_PASSWORD`,
`AWESOME_THINGS_TOKEN` and `TZ` in a `.env` file next to the repository's `docker-compose.yml`, then:

```bash
docker compose up -d     # → http://localhost:32123, MCP at /mcp/auth/<token>
HOST_PORT=32124 docker compose up -d   # next to a local awesome-things already on 32123
```

- **Unofficial protocol.** Cultured Code publishes no API; the client follows the
  reverse-engineered [things-cloud-sdk](https://github.com/arthursoares/things-cloud-sdk). Keep a
  Things backup, and expect a rare breakage after a Things update — unknown data stops the sync
  instead of being guessed at.
- **Your password stays with you** — it goes only to `cloud.culturedcode.com`. The replayed account
  is cached in `~/.local/share/awesome-things/cloud/` (`/data` in Docker) with mode `600`.
- **`TZ` matters**: "today" is computed in the server's time zone.
- Evening, reminders (`--when today@14:00`) and checklists work without `AWESOME_THINGS_URL_TOKEN`.
- The backend defaults to AppleScript on macOS and to the cloud everywhere else.

### As a JS/TS library

```ts
import { createTodo, listTodos, completeTodo } from 'awesome-things';

// Create a todo
await createTodo({ name: 'Buy milk', list: 'today' });

// List today's open todos
const todos = await listTodos({ list: 'today', status: 'open' });

// Complete a todo
await completeTodo({ name: 'Buy milk' });
```

---

## Configuration

### Tunneling

Built-in tunnel support exposes the local server for remote access — useful for connecting AI clients (ChatGPT, Claude) to Things3 on your Mac. Three providers are supported.

```bash
# localtunnel (default) — free, no signup, no config
things server --tunnel
things server --tunnel --domain myapp                     # custom subdomain

# ngrok — needs an auth token
things server --tunnel=ngrok --ngrok-token=YOUR_TOKEN
NGROK_AUTHTOKEN=YOUR_TOKEN things server --tunnel=ngrok
things server --tunnel=ngrok --domain myapp.ngrok-free.app

# frp — self-hosted reverse proxy; needs the `frpc` binary + your own frp server
FRP_SERVER_ADDR=frp.example.com things server --tunnel=frp
FRP_SERVER_ADDR=frp.example.com things server --tunnel=frp --domain myapp
```

### Config file

Settings live in `~/.config/awesome-things/config.json` (or `$XDG_CONFIG_HOME/awesome-things/`,
or any path in `AWESOME_THINGS_CONFIG`). Every key mirrors an environment variable below:

```json
{
  "$schema": "https://unpkg.com/awesome-things/config.schema.json",
  "port": 32123,
  "token": "your-bearer-token",
  "urlToken": "things-url-scheme-token",
  "tunnel": "frp",
  "domain": "things.example.com",
  "backend": "cloud",
  "cloud": { "email": "you@example.com", "password": "things-cloud-password" },
  "mcp": { "url": "https://things.example.com/mcp", "token": "its-bearer-token" },
  "frp": { "serverAddr": "frp.example.com", "serverPort": 7000, "token": "frp-token" },
  "ngrok": { "authtoken": "ngrok-token" }
}
```

- **Comments:** JSON has none, so any key starting with `_` or `//` is ignored at every level —
  `"_frp": {...}` switches a section off, `"_note": "..."` explains a value. Any other unknown key
  is a typo and an error.
- **Precedence:** CLI flag > environment variable > `config.json` > default.
- `$schema` gives your editor autocompletion and validation; the schema ships in the npm package.
- An invalid file stops the process with the exact field at fault — a server never starts with
  half a config. Keep it `chmod 600`: it holds tokens, and a looser mode prints a warning.
- The daemon rereads the file on every start, so after editing it `things daemon restart` is
  enough. Values that come from the file are never frozen into the launchd plist.

### Environment variables

| Variable | Purpose | Default |
|---|---|---|
| `AWESOME_THINGS_PORT` / `PORT` | HTTP server port | `32123` |
| `AWESOME_THINGS_TOKEN` | Bearer token for the HTTP/MCP API | random per start |
| `AWESOME_THINGS_TUNNEL` | Tunnel provider (`localtunnel`, `ngrok`, `frp`) | — |
| `AWESOME_THINGS_DOMAIN` | Tunnel domain / subdomain | — |
| `AWESOME_THINGS_URL_TOKEN` | Things URL-scheme token — needed for `evening`, reminder times (`--when 2026-09-12@11:00`) and checklist items. Things → Settings → General | — |
| `AWESOME_THINGS_BACKEND` | `applescript` (Things3 app) or `cloud` (Things Cloud, no Mac) | `applescript` on macOS, `cloud` elsewhere |
| `AWESOME_THINGS_CLOUD_EMAIL` | Things Cloud account email (cloud backend) | — |
| `AWESOME_THINGS_CLOUD_PASSWORD` | Things Cloud account password (cloud backend) | — |
| `AWESOME_THINGS_CLOUD_CACHE` | Path of the cloud cache file | `~/.local/share/awesome-things/cloud/<hash>.json` |
| `AWESOME_THINGS_MCP_URL` | MCP URL of a remote awesome-things server — `things watch` reads from it instead of the local one | — |
| `AWESOME_THINGS_MCP_TOKEN` | Bearer token of that server | — |
| `NGROK_AUTHTOKEN` | ngrok auth token | — |
| `FRP_SERVER_ADDR` | frp server address (required for frp) | — |
| `FRP_SERVER_PORT` | frp server port | `7000` |
| `FRP_TOKEN` | frp authentication token | — |
| `FRP_PROTOCOL` | frp protocol (`http` or `https`) | `https` |
| `FRP_SUBDOMAIN` | frp subdomain | — |
| `FRP_REMOTE_PORT` | frp remote port mapping | — |
| `FRP_PROXY_NAME` | proxy name in `frpc` | `things` |

> All `FRP_*` variables also accept the `AWESOME_THINGS_FRP_*` prefix.

---

## How it works

Every operation has two implementations. The **AppleScript** one builds a snippet, runs it via
`osascript` against the Things3 app and parses the result. The **cloud** one (`src/cloud/`) replays
your Things Cloud history into memory, answers reads from it and commits writes back as new events.
The four interfaces are thin layers over the same set of operations.

| Module | Responsibility |
|---|---|
| `src/api.ts` | Public JS/TS API — re-exports all functions and types |
| `src/mcp.ts` | MCP server (stdio transport) |
| `src/server.ts` | HTTP REST API + MCP-over-HTTP (`Bun.serve`) |
| `src/cli.ts` | CLI (yargs) — `things` / `thi` / `awesome-things` |
| `src/api/*.ts` | The 23 todo / project / area / list / move operations |
| `src/utils/applescript.ts` | `execute`, `tellThings`, `quoteString` helpers |
| `src/utils/tunnel.ts` | localtunnel / ngrok / frp providers |
| `src/utils/auth.ts` | Bearer-token resolution & checks |

All operations identify todos and projects **by name** or by `id`, and every input is validated with a Zod schema. Todo operations also accept `ids: string[]` and then run as a batch.

**Done, cancelled and deleted are three different things.** `completeTodo` puts a todo in the
Logbook as *done* — do not use it to get rid of a todo you created by mistake, or the Logbook ends
up full of work nobody did. Use `cancelTodo` when the work will not happen, and `deleteTodo` /
`deleteProject` (which move the item to the **Trash**) when it should never have existed.

**What Things3 itself cannot do:** recurring todos (`repeat`) and headings inside a project are
exposed by neither AppleScript nor the URL scheme, so this package cannot set them — Repeat has to
be set by hand in Things, and headings need a `things:///json` payload.

### macOS permissions

Things3 must be **running**, and the app that launched the process (Terminal, your editor, an agent
runtime) needs **Automation** access to Things3 in System Settings → Privacy & Security →
Automation. Without it macOS withholds the scripting dictionary and every call fails with
`-2740` / `-2741` / `-1743` — the package detects that and says so instead of forwarding raw
AppleScript noise. Sandboxed environments without Apple Events access cannot reach Things3 at all.

---

## API Reference

### Core functions

```ts
import {
  createTodo,
  searchTodos,
  updateTodo,
  createProject,
  moveTodoToProject,
  deleteTodo,
} from 'awesome-things';

// Create with all options
await createTodo({
  name: 'Submit report',
  notes: 'Q1 financials',
  due_date: '2026-03-01',
  tags: ['work', 'urgent'],
  list: 'today',
});

// Create a todo directly in an area
await createTodo({ name: 'Fix leak', area: 'Home' });

// Search across all lists
const results = await searchTodos({ query: 'report' });

// Update a todo
await updateTodo({ name: 'Submit report', new_due_date: '2026-03-15' });

// Create a project together with its todos
await createProject({
  name: 'Q1 Planning',
  area: 'Work',
  todos: ['Draft the roadmap', { name: 'Review with the team', when: 'tomorrow' }],
});
await moveTodoToProject({ todo_name: 'Submit report', project_name: 'Q1 Planning' });

// Trash seven todos in one call — and see which ones failed
const result = await deleteTodo({ ids: ['ABC', 'DEF', 'GHI'] });
result.ids;      // the ones that worked
result.results;  // [{ id, ok, message }, ...]
```

<details>
<summary><strong>All 21 functions</strong></summary>

Every todo function accepts `ids: string[]` instead of `id` to run as a batch.

- `createTodo({ name, notes?, due_date?, when?, tags?, list?, project?, area?, checklist? })` — create a todo
- `listTodos({ list, status? })` — list todos
- `completeTodo({ name?, id?, ids? })` — mark as done (→ Logbook)
- `cancelTodo({ name?, id?, ids? })` — mark as cancelled (→ Logbook)
- `deleteTodo({ name?, id?, ids? })` — delete (→ Trash)
- `updateTodo({ name?, id?, ids?, new_name?, new_notes?, new_due_date?, new_when?, new_tags?, new_checklist? })` — update a todo
- `getTodo({ id })` — one todo with notes, deadline, when, tags, project, area and dates
- `searchTodos({ query })` — search todos by name
- `createProject({ name, notes?, area?, todos? })` — create a project, optionally with its todos
- `updateProject({ project_name, new_name?, new_notes?, new_due_date?, new_tags?, new_area? })` — update a project
- `deleteProject({ project_name })` — delete a project and its todos (→ Trash)
- `listProjects({ area? })` — list projects
- `getProjectTodos({ project_name, status? })` — get project todos
- `getAreaTodos({ area_name, status? })` — todos sitting directly in an area
- `listTags()` — list all tags
- `listAreas()` — list all areas
- `createArea({ name })` — create an area, or return the one with exactly this name
- `moveTodo({ todo_name?, id?, ids?, destination })` — move todo to a list
- `moveTodoToProject({ todo_name?, id?, ids?, project_name })` — move todo to a project
- `moveTodoToArea({ todo_name?, id?, ids?, area_name })` — move todo to an area
- `moveProjectToArea({ project_name, area_name })` — move project to an area
- `removeTodoFromProject({ todo_name?, id?, ids? })` — remove todo from its project
- `removeProjectFromArea({ project_name })` — remove project from its area

</details>

### Subpath imports

```ts
import { createTodo } from 'awesome-things';        // main aggregator
import { createTodo } from 'awesome-things/api';    // direct API
import 'awesome-things/mcp';                         // MCP server
import 'awesome-things/server';                      // HTTP server
import 'awesome-things/cli';                         // CLI
```

### Custom AppleScript

```ts
import { execute, tellThings } from 'awesome-things';

const result = await execute(
  tellThings('show quick entry panel with properties {name:"Hello"}'),
);
```

---

## Examples

Add a todo for every `.log` file in the current directory:

```bash
for f in *.log; do thi add "Review $f" --list today; done
```

List today's open todos as JSON and pipe into `jq`:

```bash
thi list today --status open --json | jq '.todos[].name'
```

---

## Tests

```bash
bun run test          # lint + types + unit tests + size-limit
bun run test:unit     # unit tests only (bun:test)
```

Unit tests cover the pure functions (AppleScript helpers, Zod schemas) and the HTTP server. Integration tests require macOS with Things3 running.

---

## Development

```bash
bun install
bun run build       # build (tsdown -> lib/)
bun run dev         # watch mode
bun run start       # MCP server (stdio)
bun run server      # HTTP API server
bun run cli         # run the CLI
bun run fix         # auto-fix lint & formatting (biome)
```

---

## Limitations

- **AppleScript backend:** macOS only; Things3 must be installed and running.
- **Cloud backend:** relies on the unofficial Things Cloud protocol; recurring todos and headings
  are read-only (repeating templates are hidden, headings are not created).
- Operations identify items **by name** (or `id`); duplicate names act on the first match.

---

## License

MIT © [Igor Suvorov](https://github.com/isuvorov) — see [LICENSE](LICENSE).

---

**awesome-things** — _Manage Things3 from anywhere_ 📋
