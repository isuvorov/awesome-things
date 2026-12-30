#!/usr/bin/env node
import './settings/autoload.js';
import yargs, { type Argv } from 'yargs';
import { hideBin } from 'yargs/helpers';
import { createArea, getAreaTodos } from './api/area-ops.js';
import { listAreas, listTags } from './api/list-ops.js';
import {
  moveProjectToArea,
  moveTodo,
  moveTodoToArea,
  moveTodoToProject,
  removeProjectFromArea,
  removeTodoFromProject,
} from './api/move-ops.js';
import {
  createProject,
  deleteProject,
  getProjectTodos,
  listProjects,
  updateProject,
} from './api/project-ops.js';
import {
  cancelTodo,
  completeTodo,
  createTodo,
  deleteTodo,
  listTodos,
  searchTodos,
  updateTodo,
} from './api/todo-ops.js';
import { appName, appVersion, defaultPort } from './config.js';
import type { DaemonResult, InstallOptions } from './daemon/ops.js';
import { errorMessage } from './server/errors.js';
import { bold, cyan, dim, green, isInteractive, yellow } from './server/logger.js';
import { cleanCompletions } from './tools/completion.js';
import { type FormatStyle, type Formatters, getFormatters } from './tools/formatters.js';

const LIST_CHOICES = ['inbox', 'today', 'anytime', 'upcoming', 'someday', 'logbook'] as const;
const TARGET_LIST_CHOICES = ['inbox', 'today', 'evening', 'anytime', 'someday'] as const;
const MOVE_DEST_CHOICES = ['inbox', 'today', 'evening', 'anytime', 'upcoming', 'someday'] as const;
const STATUS_CHOICES = ['open', 'completed', 'all'] as const;

let useJson = false;
let fmt: Formatters = getFormatters('pretty');

/**
 * `after` runs once the result is printed, for handlers that keep working afterwards —
 * `daemon` attaches to the logs. It must not widen the return type: a yargs handler has
 * to stay `Promise<void>`, or every `.command()` below falls back to the options overload.
 */
async function run(
  fn: () => Promise<any>,
  format: (r: any) => string,
  after?: (result: any) => Promise<void>,
): Promise<void> {
  try {
    const result = await fn();
    if (useJson) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(format(result));
    }
    if (after) await after(result);
  } catch (err) {
    console.error('Error:', errorMessage(err));
    process.exit(1);
  }
}

/**
 * The plist settings, shared by `daemon` and `daemon install`. Generic over the inherited
 * options: a plain `Argv` would erase them and break the whole `.command()` chain below.
 */
const daemonConfigOptions = <T>(y: Argv<T>) =>
  y
    .option('port', { type: 'number', alias: 'p', describe: 'Port to listen on' })
    .option('token', {
      type: 'string',
      describe:
        'Bearer token to pin into the agent (default: AWESOME_THINGS_TOKEN env or generated). Use --no-token to disable auth.',
    })
    .option('tunnel', {
      choices: ['localtunnel', 'ngrok', 'frp', 'none'] as const,
      describe: 'Tunnel provider (default: AWESOME_THINGS_TUNNEL env)',
    })
    .option('domain', { type: 'string', describe: 'Tunnel domain' })
    .option('color', {
      type: 'boolean',
      default: true,
      describe: 'Keep ANSI colour in the log files (--no-color for greppable plain text)',
    })
    .option('launcher', {
      type: 'boolean',
      default: true,
      describe:
        'Run through the awesome-things.app launcher, so Automation is granted to it and not to bun/node (--no-launcher to skip)',
    });

/** Registered twice: as `logs` and as `daemon logs` — the short one is what gets typed. */
const LOGS_DESCRIPTION = 'Show the server logs (tail of the daemon log files)';

const logsOptions = <T>(y: Argv<T>) =>
  y
    .option('follow', {
      type: 'boolean',
      alias: 'f',
      default: false,
      describe: 'Keep streaming new lines (Ctrl+C to detach)',
    })
    .option('lines', {
      type: 'number',
      alias: 'n',
      default: 50,
      describe: 'How many lines to show first',
    })
    .option('err', { type: 'boolean', default: false, describe: 'Only the error log' })
    .option('out', { type: 'boolean', default: false, describe: 'Only the stdout log' })
    .option('clear', { type: 'boolean', default: false, describe: 'Truncate the logs' });

const logsHandler = async (argv: Record<string, unknown>) => {
  const { runLogs, wantsFollow } = await import('./daemon/logs.js');
  const stream = argv.err && !argv.out ? 'err' : argv.out && !argv.err ? 'out' : 'all';
  process.exit(
    await runLogs({
      follow: wantsFollow(argv.follow),
      lines: argv.lines as number,
      stream,
      clear: argv.clear as boolean,
    }),
  );
};

function daemonConfig(argv: Record<string, unknown>): InstallOptions {
  // `--no-token` arrives as `token: false`, which no string cast would survive.
  const noToken = argv.token === false || argv.noToken === true;
  return {
    port: argv.port as number | undefined,
    token: typeof argv.token === 'string' ? argv.token : undefined,
    noToken: noToken || undefined,
    tunnel: argv.tunnel as string | undefined,
    domain: argv.domain as string | undefined,
    color: argv.color as boolean | undefined,
    launcher: argv.launcher as boolean | undefined,
  };
}

yargs(hideBin(process.argv))
  .scriptName(appName)
  .usage('$0 <command> [options]')
  .option('json', {
    type: 'boolean',
    global: true,
    default: false,
    describe: 'Output as JSON',
  })
  .option('format', {
    alias: 'f',
    choices: ['pretty', 'table', 'plain'] as const,
    global: true,
    default: 'pretty' as const,
    describe: 'Output format',
  })
  // `-f` means --follow in `daemon logs`, and yargs then hands --format a boolean.
  // Normalise before validation, otherwise `daemon logs -f` dies on the choices check.
  .middleware((argv) => {
    if (typeof argv.format !== 'string') argv.format = 'pretty';
  }, true)
  .middleware((argv) => {
    useJson = !!argv.json;
    fmt = getFormatters(argv.format as FormatStyle);
  })
  .demandCommand(1, 'Please specify a command')
  .showHelpOnFail(false)
  .fail((msg, err, yargsInstance) => {
    // A handler that threw arrives with msg === null — printing the help text then
    // buries the only useful line. Report the error and stop.
    if (!msg && err) {
      console.error(`\x1b[31mError: ${errorMessage(err)}\x1b[0m`);
      process.exit(1);
    }

    yargsInstance.showHelp((help) => {
      const colored = help
        // Insert "Other commands:" before the first Things3 command (before colorization).
        // Anchored on `add` itself: the server/daemon block above it keeps growing.
        .replace(new RegExp(`^(  ${appName} add\\b)`, 'm'), `\n${yellow('Other commands:')}\n$1`)
        .replace(/^(.*<command> \[options\])$/m, bold('$1'))
        .replace(/^(Commands:)$/m, yellow('$1'))
        .replace(/^(Options:)$/m, yellow('$1'))
        .replace(
          new RegExp(`^( {2}${appName} )([\\w-]+(?:\\s+[<[][\\w.]+[>\\]])*)`, 'gm'),
          (_m, _prefix, cmd) => `  ${green(appName)} ${cyan(cmd)}`,
        )
        .replace(
          /^( {2,})(-\w,\s+)?(--[\w-]+)/gm,
          (_m, indent, short, long) =>
            `${indent}${short ? `${yellow(short.trimEnd())} ` : ''}${yellow(long)}`,
        );
      console.log(colored);
    });

    if (msg === 'Please specify a command') {
      const config = { mcpServers: { things3: { command: `npx -y ${appName} mcp` } } };
      console.log(dim('  '));
      console.log(dim('  ── MCP config (CLI) ──'));
      for (const line of JSON.stringify(config, null, 2).split('\n')) {
        console.log(`  ${dim(line)}`);
      }
      console.log();
      console.log(dim('  ── MCP config for ChatGPT ──'));
      console.log(`  ${dim(` Run: ${appName} server --tunnel`)}`);
    }

    console.log();
    console.error(`\x1b[31m${msg}\x1b[0m`);
    process.exit(1);
  })

  // ── Info ────────────────────────────────────────────────────────

  .command(
    'info',
    'Show package, installation and environment info',
    () => {},
    async () => {
      const { collectInfo, formatInfo } = await import('./tools/info.js');
      await run(async () => collectInfo(), formatInfo);
    },
  )

  .command(
    'completion',
    'Print the Tab-completion script for awesome-things, things and thi — add it with: awesome-things completion >> ~/.zshrc',
    (y) =>
      y
        .option('shell', {
          choices: ['zsh', 'bash'] as const,
          describe: 'Shell to write it for (default: the one in $SHELL)',
        })
        .option('fpath', {
          type: 'boolean',
          default: false,
          describe:
            'zsh: print it as a file for a $fpath directory, for setups where oh-my-zsh runs compinit later — awesome-things completion --fpath > <dir>/_awesome-things',
        }),
    async (argv) => {
      const { completionScript, detectShell } = await import('./tools/completion.js');
      const shell = argv.fpath ? 'zsh' : (argv.shell ?? detectShell());
      process.stdout.write(completionScript(shell, { fpath: argv.fpath }));
    },
  )

  .command(
    'rex',
    "Print a Rex init.lua block: Cmd+Alt+W opens watch for the current pane's folder on the right — add it with: awesome-things rex >> ~/.config/rex/init.lua",
    () => {},
    async () => {
      const { REX_SNIPPET } = await import('./tools/rex.js');
      process.stdout.write(REX_SNIPPET);
    },
  )

  // ── MCP server ──────────────────────────────────────────────────

  .command(
    'mcp',
    'Start MCP server (stdio transport)',
    () => {},
    async () => {
      const { startMcpServer } = await import('./mcp.js');
      await startMcpServer();
    },
  )

  // ── HTTP server ────────────────────────────────────────────────

  .command(
    'server',
    'Start HTTP API server with MCP-over-HTTP support',
    (y) =>
      y
        .option('port', {
          type: 'number',
          alias: 'p',
          describe: 'Port to listen on (default: 32123)',
        })
        .option('token', {
          type: 'string',
          describe:
            'Bearer token (default: AWESOME_THINGS_TOKEN env or random). Use --no-token to disable auth.',
        })
        .option('tunnel', {
          describe:
            'Enable tunnel: --tunnel (localtunnel), --tunnel=ngrok, or --tunnel=frp (AWESOME_THINGS_TUNNEL env)',
        })
        .option('ngrok-token', {
          type: 'string',
          describe: 'ngrok auth token (or NGROK_AUTHTOKEN env)',
        })
        .option('domain', {
          type: 'string',
          describe:
            'Tunnel domain (AWESOME_THINGS_DOMAIN env). Subdomain "myapp" or full "myapp.example.com"',
        }),
    async (argv) => {
      const rawTunnel =
        (argv.tunnel as string | boolean | undefined) || process.env.AWESOME_THINGS_TUNNEL;
      let tunnel: 'localtunnel' | 'ngrok' | 'frp' | undefined;
      if (rawTunnel === true || rawTunnel === 'localtunnel') tunnel = 'localtunnel';
      else if (rawTunnel === 'ngrok') tunnel = 'ngrok';
      else if (rawTunnel === 'frp') tunnel = 'frp';
      else if (rawTunnel && typeof rawTunnel === 'string') {
        console.error(
          `Invalid tunnel provider: ${rawTunnel}. Use "localtunnel", "ngrok", or "frp"`,
        );
        process.exit(1);
      }

      // yargs --no-token negation sets argv.token to false at runtime
      const noToken = (argv.token as unknown) === false || (argv as any).noToken === true;
      const { startServer } = await import('./server.js');
      await startServer({
        port: argv.port,
        token: typeof argv.token === 'string' ? argv.token : undefined,
        noToken: noToken || undefined,
        tunnel,
        ngrokToken: argv.ngrokToken as string | undefined,
        domain: argv.domain as string | undefined,
      });
    },
  )

  .command('logs', LOGS_DESCRIPTION, logsOptions, logsHandler)

  // ── Daemon ──────────────────────────────────────────────────────

  .command(
    'daemon',
    'Run the HTTP server in the background (launchd, macOS)',
    (y) =>
      y
        .command(
          ['$0', 'up'],
          'Make sure it runs: installs it on the first run, starts it when down, then follows the logs',
          (y) =>
            daemonConfigOptions(y).option('attach', {
              type: 'boolean',
              default: true,
              describe: 'Follow the logs once it is up (--no-attach to only print the status)',
            }),
          async (argv) => {
            const { upDaemon } = await import('./daemon/ops.js');
            const { formatDaemonResult } = await import('./daemon/format.js');
            await run(
              () => upDaemon(daemonConfig(argv)),
              formatDaemonResult,
              async (result: DaemonResult) => {
                // Attaching is for a human at a terminal — piped or JSON output stays finite.
                if (!result.ok || !argv.attach || useJson || !isInteractive) return;
                const { runLogs } = await import('./daemon/logs.js');
                process.exit(await runLogs({ follow: true, lines: 20 }));
              },
            );
          },
        )
        .command(
          'install',
          'Install the launchd agent and start it',
          (y) =>
            daemonConfigOptions(y).option('start', {
              type: 'boolean',
              default: true,
              describe: 'Start right after installing (--no-start to only write the plist)',
            }),
          async (argv) => {
            const { installDaemon } = await import('./daemon/ops.js');
            const { formatDaemonResult } = await import('./daemon/format.js');
            await run(
              () => installDaemon({ ...daemonConfig(argv), start: argv.start as boolean }),
              formatDaemonResult,
            );
          },
        )
        .command(
          'uninstall',
          'Stop the daemon and remove the launchd agent',
          (y) =>
            y.option('purge', {
              type: 'boolean',
              default: false,
              describe: 'Also delete the log files',
            }),
          async (argv) => {
            const { uninstallDaemon } = await import('./daemon/ops.js');
            const { formatDaemonResult } = await import('./daemon/format.js');
            await run(() => uninstallDaemon({ purge: argv.purge }), formatDaemonResult);
          },
        )
        .command(
          'start',
          'Start the installed daemon',
          () => {},
          async () => {
            const { startDaemon } = await import('./daemon/ops.js');
            const { formatDaemonResult } = await import('./daemon/format.js');
            await run(() => startDaemon(), formatDaemonResult);
          },
        )
        .command(
          'stop',
          'Stop the daemon',
          () => {},
          async () => {
            const { stopDaemon } = await import('./daemon/ops.js');
            const { formatDaemonResult } = await import('./daemon/format.js');
            await run(() => stopDaemon(), formatDaemonResult);
          },
        )
        .command(
          'restart',
          'Restart the daemon (picks up a new build)',
          () => {},
          async () => {
            const { restartDaemon } = await import('./daemon/ops.js');
            const { formatDaemonResult } = await import('./daemon/format.js');
            await run(() => restartDaemon(), formatDaemonResult);
          },
        )
        .command(
          'status',
          'Show whether the daemon runs and answers',
          () => {},
          async () => {
            const { daemonStatus } = await import('./daemon/ops.js');
            const { formatDaemonResult } = await import('./daemon/format.js');
            await run(() => daemonStatus(), formatDaemonResult);
          },
        )
        .command('logs', LOGS_DESCRIPTION, logsOptions, logsHandler),
    () => {},
  )

  // ── Todo commands ─────────────────────────────────────────────

  .command(
    'add <name>',
    'Create a new todo',
    (y) =>
      y
        .positional('name', { type: 'string', demandOption: true, describe: 'Todo name' })
        .option('notes', { type: 'string', alias: 'n', describe: 'Notes' })
        .option('due', { type: 'string', alias: 'd', describe: 'Deadline (YYYY-MM-DD)' })
        .option('when', {
          type: 'string',
          alias: 'w',
          describe:
            'When it shows up: YYYY-MM-DD[@HH:MM] | today | tomorrow | evening | anytime | someday',
        })
        .option('tags', { type: 'array', alias: 't', string: true, describe: 'Tags' })
        .option('list', { choices: TARGET_LIST_CHOICES, alias: 'l', describe: 'Target list' })
        .option('project', {
          type: 'string',
          alias: 'p',
          describe: 'Project to create the todo in',
        })
        .option('area', {
          type: 'string',
          alias: 'a',
          describe: 'Area to place the todo in',
        })
        .option('checklist', {
          type: 'array',
          alias: 'c',
          string: true,
          describe: 'Checklist items (needs AWESOME_THINGS_URL_TOKEN)',
        }),
    (argv) =>
      run(
        () =>
          createTodo({
            name: argv.name!,
            notes: argv.notes,
            due_date: argv.due,
            tags: argv.tags as string[] | undefined,
            when: argv.when as string | undefined,
            list: argv.list,
            project: argv.project,
            area: argv.area,
            checklist: argv.checklist as string[] | undefined,
          }),
        fmt.formatAction,
      ),
  )

  .command(
    'list [list]',
    'List todos from a list',
    (y) =>
      y
        .positional('list', {
          choices: LIST_CHOICES,
          default: 'today' as const,
          describe: 'Which list to show',
        })
        .option('status', {
          choices: STATUS_CHOICES,
          alias: 's',
          describe: 'Filter by status',
        }),
    (argv) => run(() => listTodos({ list: argv.list, status: argv.status }), fmt.formatTodos),
  )

  .command(
    'done [name]',
    'Mark a todo as completed',
    (y) =>
      y
        .positional('name', { type: 'string', describe: 'Todo name' })
        .option('id', { type: 'string', describe: 'Todo ID' })
        .option('ids', { type: 'array', string: true, describe: 'Several todo IDs (batch)' }),
    (argv) =>
      run(
        () => completeTodo({ name: argv.name, id: argv.id, ids: argv.ids as string[] | undefined }),
        fmt.formatAction,
      ),
  )

  .command(
    'cancel [name]',
    'Mark a todo as cancelled (it will not happen)',
    (y) =>
      y
        .positional('name', { type: 'string', describe: 'Todo name' })
        .option('id', { type: 'string', describe: 'Todo ID' })
        .option('ids', { type: 'array', string: true, describe: 'Several todo IDs (batch)' }),
    (argv) =>
      run(
        () => cancelTodo({ name: argv.name, id: argv.id, ids: argv.ids as string[] | undefined }),
        fmt.formatAction,
      ),
  )

  .command(
    ['rm [name]', 'trash [name]'],
    'Delete a todo (moves it to the Trash)',
    (y) =>
      y
        .positional('name', { type: 'string', describe: 'Todo name' })
        .option('id', { type: 'string', describe: 'Todo ID' })
        .option('ids', { type: 'array', string: true, describe: 'Several todo IDs (batch)' }),
    (argv) =>
      run(
        () => deleteTodo({ name: argv.name, id: argv.id, ids: argv.ids as string[] | undefined }),
        fmt.formatAction,
      ),
  )

  .command(
    'update [name]',
    'Update a todo',
    (y) =>
      y
        .positional('name', {
          type: 'string',
          describe: 'Current todo name',
        })
        .option('id', { type: 'string', describe: 'Todo ID' })
        .option('new-name', { type: 'string', describe: 'New name' })
        .option('new-notes', { type: 'string', describe: 'New notes' })
        .option('new-due', {
          type: 'string',
          describe: "New due date (YYYY-MM-DD or 'none')",
        })
        .option('new-tags', { type: 'array', string: true, describe: 'New tags' })
        .option('new-when', {
          type: 'string',
          describe:
            "New When date: YYYY-MM-DD[@HH:MM], today/tomorrow/evening/anytime/someday, or 'none'",
        })
        .option('new-checklist', {
          type: 'array',
          string: true,
          describe: 'Replace the checklist (needs AWESOME_THINGS_URL_TOKEN)',
        })
        .option('ids', { type: 'array', string: true, describe: 'Several todo IDs (batch)' }),
    (argv) =>
      run(
        () =>
          updateTodo({
            id: argv.id,
            name: argv.name,
            ids: argv.ids as string[] | undefined,
            new_name: argv.newName as string | undefined,
            new_notes: argv.newNotes as string | undefined,
            new_due_date: argv.newDue as string | undefined,
            new_tags: argv.newTags as string[] | undefined,
            new_when: argv.newWhen as string | undefined,
            new_checklist: argv.newChecklist as string[] | undefined,
          }),
        fmt.formatAction,
      ),
  )

  .command(
    'search <query>',
    'Search todos by name',
    (y) => y.positional('query', { type: 'string', demandOption: true, describe: 'Search query' }),
    (argv) => run(() => searchTodos({ query: argv.query! }), fmt.formatSearch),
  )

  .command(
    ['watch [project]', 'tui [project]'],
    'Live full-screen view of a project, area or list — refreshes itself (read-only)',
    (y) =>
      y
        .positional('project', {
          type: 'string',
          describe:
            'Project to watch, by name (exact case wins) or id. Default: the project of this folder ("path: <repo root>" in its notes, or named like the folder in "AI Space")',
        })
        .option('area', { type: 'string', alias: 'a', describe: 'Watch the todos of an area' })
        .option('list', { choices: LIST_CHOICES, alias: 'l', describe: 'Watch a list' })
        .option('tag', {
          type: 'string',
          alias: 't',
          describe:
            'Only todos with this tag. Alone: across every project (Anytime) — --tag 👑 is everything waiting for you',
        })
        .option('interval', {
          type: 'number',
          alias: 'i',
          default: 5,
          describe: 'Seconds between refreshes (0 = only when you press r)',
        })
        .option('done', {
          type: 'boolean',
          describe:
            'Show every completed todo, not only those of the last hour (c toggles; a pipe shows all unless --no-done)',
        })
        .option('notes', {
          type: 'boolean',
          default: false,
          describe: 'Show the first line of notes (n toggles)',
        })
        .option('title', {
          type: 'boolean',
          default: true,
          describe:
            'Name the terminal tab after what is watched (👑 while todos wait for you) and report them to Rex (--no-title to leave the tab alone)',
        })
        .option('links', {
          type: 'boolean',
          default: true,
          describe:
            'Clickable links (Cmd+click): todos open in Things3, urls from notes in the browser (--no-links if your terminal prints them as junk)',
        })
        .option('server', {
          type: 'string',
          describe: `Server to read from (default: the one in AWESOME_THINGS_MCP_URL, else the local http://localhost:${defaultPort}; --server with no value: the local one)`,
        })
        .option('token', {
          type: 'string',
          describe:
            "Bearer token (default: AWESOME_THINGS_MCP_TOKEN for that server; for the local one the daemon's plist, the config file, then AWESOME_THINGS_TOKEN)",
        })
        .option('direct', {
          type: 'boolean',
          default: false,
          describe:
            'Skip the server and call Things3 / Things Cloud from here (on macOS this terminal then needs Automation access to Things3)',
        }),
    async (argv) => {
      try {
        const seconds = argv.interval;
        if (!Number.isFinite(seconds) || (seconds !== 0 && seconds < 1)) {
          throw new Error('--interval is in seconds: 0 (only on r) or at least 1');
        }
        const { createSource, resolveEndpoint } = await import('./tui/source.js');
        const { runWatch } = await import('./tui/app.js');
        // Loaded now: by the time Ctrl+R is pressed a new build may have replaced this file.
        const { restart } = await import('./tui/restart.js');
        // Only the local default needs the installed agent's port and token.
        const mcpUrl = process.env.AWESOME_THINGS_MCP_URL;
        const local = !argv.direct && !argv.server && (argv.server !== undefined || !mcpUrl);
        const installed = local
          ? await import('./daemon/ops.js')
              .then((ops) => ops.installedServer())
              .catch(() => undefined)
          : undefined;
        const { loadUserConfig, readUserConfig } = await import('./settings/load.js');
        const endpoint = resolveEndpoint({
          direct: argv.direct,
          server: argv.server,
          token: argv.token,
          envToken: process.env.AWESOME_THINGS_TOKEN,
          mcp: { url: mcpUrl, token: process.env.AWESOME_THINGS_MCP_TOKEN },
          defaultPort,
          installed,
          file: local ? readUserConfig() : undefined,
        });
        const nothingPicked =
          argv.project === undefined &&
          argv.area === undefined &&
          argv.list === undefined &&
          argv.tag === undefined;
        const { gitRoot, tildify } = await import('./tui/folder.js');
        const source = createSource({
          project: argv.project,
          area: argv.area,
          list: argv.list,
          folder: nothingPicked ? process.cwd() : undefined,
          root: nothingPicked ? gitRoot(process.cwd()) : undefined,
          tag: argv.tag,
          ...endpoint,
        });
        const end = await runWatch(source, {
          intervalMs: seconds * 1000,
          showDone: argv.done,
          showNotes: argv.notes,
          links: argv.links,
          title: argv.title,
          folder: tildify(process.cwd()),
        });
        if (end === 'restart') restart(loadUserConfig().keys);
        process.exit(0);
      } catch (err) {
        console.error('Error:', errorMessage(err));
        process.exit(1);
      }
    },
  )

  // ── Project commands ──────────────────────────────────────────

  .command(
    'project',
    'Project operations',
    (y) =>
      y
        .command(
          'add <name>',
          'Create a new project',
          (y) =>
            y
              .positional('name', {
                type: 'string',
                demandOption: true,
                describe: 'Project name',
              })
              .option('notes', { type: 'string', alias: 'n', describe: 'Notes' })
              .option('area', { type: 'string', alias: 'a', describe: 'Area name' })
              .option('todo', {
                type: 'array',
                alias: 'T',
                string: true,
                describe: 'Todo to create inside the project (repeatable)',
              }),
          (argv) =>
            run(
              () =>
                createProject({
                  name: argv.name!,
                  notes: argv.notes,
                  area: argv.area,
                  todos: argv.todo as string[] | undefined,
                }),
              fmt.formatAction,
            ),
        )
        .command(
          ['rm [name]', 'trash [name]'],
          'Delete a project (moves it and its todos to the Trash)',
          (y) =>
            y
              .positional('name', { type: 'string', describe: 'Project name' })
              .option('id', { type: 'string', describe: 'Project ID' }),
          (argv) =>
            run(() => deleteProject({ id: argv.id, project_name: argv.name }), fmt.formatAction),
        )
        .command(
          'update <name>',
          'Update a project',
          (y) =>
            y
              .positional('name', {
                type: 'string',
                demandOption: true,
                describe: 'Current project name',
              })
              .option('new-name', { type: 'string', describe: 'New name' })
              .option('new-notes', { type: 'string', describe: 'New notes' })
              .option('new-due', {
                type: 'string',
                describe: "New due date (YYYY-MM-DD or 'none')",
              })
              .option('new-tags', { type: 'array', string: true, describe: 'New tags' })
              .option('new-area', { type: 'string', describe: "New area (or 'none')" }),
          (argv) =>
            run(
              () =>
                updateProject({
                  project_name: argv.name!,
                  new_name: argv.newName as string | undefined,
                  new_notes: argv.newNotes as string | undefined,
                  new_due_date: argv.newDue as string | undefined,
                  new_tags: argv.newTags as string[] | undefined,
                  new_area: argv.newArea as string | undefined,
                }),
              fmt.formatAction,
            ),
        )
        .command(
          'list',
          'List projects',
          (y) => y.option('area', { type: 'string', alias: 'a', describe: 'Filter by area' }),
          (argv) => run(() => listProjects({ area: argv.area }), fmt.formatProjects),
        )
        .command(
          'todos <project>',
          'List todos in a project',
          (y) =>
            y
              .positional('project', {
                type: 'string',
                demandOption: true,
                describe: 'Project name (exact case wins) or id',
              })
              .option('status', {
                choices: STATUS_CHOICES,
                alias: 's',
                describe: 'Filter by status',
              }),
          (argv) =>
            run(
              () =>
                getProjectTodos({
                  project_name: argv.project!,
                  status: argv.status,
                }),
              fmt.formatProjectTodos,
            ),
        )
        .demandCommand(1),
    () => {},
  )

  // ── List commands (tags & areas) ──────────────────────────────

  .command(
    'tags',
    'List all tags',
    () => {},
    () => run(() => listTags(), fmt.formatTags),
  )
  .command(
    'areas',
    'List all areas',
    (y) =>
      y.command(
        'add <name>',
        'Create an area (an existing one with this exact name is returned instead)',
        (y) => y.positional('name', { type: 'string', demandOption: true, describe: 'Area name' }),
        (argv) => run(() => createArea({ name: argv.name! }), fmt.formatAction),
      ),
    () => run(() => listAreas(), fmt.formatAreas),
  )
  .command(
    'area <name>',
    'List todos that sit directly in an area',
    (y) =>
      y
        .positional('name', { type: 'string', demandOption: true, describe: 'Area name' })
        .option('status', { choices: STATUS_CHOICES, alias: 's', describe: 'Filter by status' }),
    (argv) =>
      run(() => getAreaTodos({ area_name: argv.name!, status: argv.status }), fmt.formatAreaTodos),
  )

  // ── Move commands ─────────────────────────────────────────────

  .command(
    'move',
    'Move todos and projects',
    (y) =>
      y
        .command(
          'todo [name] <destination>',
          'Move a todo to a list',
          (y) =>
            y
              .positional('name', {
                type: 'string',
                describe: 'Todo name',
              })
              .positional('destination', {
                choices: MOVE_DEST_CHOICES,
                demandOption: true,
                describe: 'Destination list',
              })
              .option('id', { type: 'string', describe: 'Todo ID' }),
          (argv) =>
            run(
              () =>
                moveTodo({
                  id: argv.id,
                  todo_name: argv.name,
                  destination: argv.destination!,
                }),
              fmt.formatAction,
            ),
        )
        .command(
          'todo-to-project [todo] <project>',
          'Move a todo to a project',
          (y) =>
            y
              .positional('todo', {
                type: 'string',
                describe: 'Todo name',
              })
              .positional('project', {
                type: 'string',
                demandOption: true,
                describe: 'Project name',
              })
              .option('id', { type: 'string', describe: 'Todo ID' }),
          (argv) =>
            run(
              () =>
                moveTodoToProject({
                  id: argv.id,
                  todo_name: argv.todo,
                  project_name: argv.project!,
                }),
              fmt.formatAction,
            ),
        )
        .command(
          'todo-to-area [todo] <area>',
          'Move a todo to an area',
          (y) =>
            y
              .positional('todo', {
                type: 'string',
                describe: 'Todo name',
              })
              .positional('area', {
                type: 'string',
                demandOption: true,
                describe: 'Area name',
              })
              .option('id', { type: 'string', describe: 'Todo ID' }),
          (argv) =>
            run(
              () =>
                moveTodoToArea({
                  id: argv.id,
                  todo_name: argv.todo,
                  area_name: argv.area!,
                }),
              fmt.formatAction,
            ),
        )
        .command(
          'project-to-area <project> <area>',
          'Move a project to an area',
          (y) =>
            y
              .positional('project', {
                type: 'string',
                demandOption: true,
                describe: 'Project name',
              })
              .positional('area', {
                type: 'string',
                demandOption: true,
                describe: 'Area name',
              }),
          (argv) =>
            run(
              () =>
                moveProjectToArea({
                  project_name: argv.project!,
                  area_name: argv.area!,
                }),
              fmt.formatAction,
            ),
        )
        .demandCommand(1),
    () => {},
  )

  // ── Remove commands ───────────────────────────────────────────

  .command(
    'remove',
    'Remove associations',
    (y) =>
      y
        .command(
          'todo-from-project [name]',
          'Remove a todo from its project',
          (y) =>
            y
              .positional('name', {
                type: 'string',
                describe: 'Todo name',
              })
              .option('id', { type: 'string', describe: 'Todo ID' }),
          (argv) =>
            run(
              () => removeTodoFromProject({ id: argv.id, todo_name: argv.name }),
              fmt.formatAction,
            ),
        )
        .command(
          'project-from-area <name>',
          'Remove a project from its area',
          (y) =>
            y.positional('name', {
              type: 'string',
              demandOption: true,
              describe: 'Project name',
            }),
          (argv) =>
            run(() => removeProjectFromArea({ project_name: argv.name! }), fmt.formatAction),
        )
        .demandCommand(1),
    () => {},
  )

  // Answers `--get-yargs-completions`, which the script from `completion` calls on every Tab.
  // Registered under a hidden name: the visible `completion` prints a script for all three bins.
  .completion('yargs-completion', false, ((
    _current: string,
    _argv: unknown,
    fallback: any,
    done: any,
  ) =>
    fallback((_err: unknown, completions: string[] | undefined) =>
      done(cleanCompletions(completions ?? [])),
    )) as any)
  .strict()
  .help()
  .alias('h', 'help')
  .version(appVersion)
  .alias('v', 'version')
  .parse();
