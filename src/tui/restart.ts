import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { isAbsolute } from 'node:path';

/**
 * Ctrl+R in `watch`: the same command again in the same pane. A pane stays open for days while
 * the program under it is rebuilt or updated; this reads it from disk anew, config file included.
 */

type Started = Pick<NodeJS.Process, 'argv' | 'argv0' | 'execArgv' | 'execPath'>;

/**
 * The command line this process was started with. `execPath` is the resolved, versioned path that
 * `brew upgrade node` removes, so the path node was called by goes first when it is a full one.
 */
export function restartCommand(
  started: Started = process,
  exists: (path: string) => boolean = existsSync,
): { file: string; args: string[] } {
  const file = [started.argv0, started.execPath].find((path) => isAbsolute(path) && exists(path));
  if (!file) throw new Error(`Cannot restart: ${started.execPath} is gone, open the pane anew`);
  return { file, args: [...started.execArgv, ...started.argv.slice(1)] };
}

/**
 * The environment without what the config file put there (`loadUserConfig().keys`): a variable
 * beats the file, so the old values would hide every later edit of it.
 */
export function restartEnv(env: NodeJS.ProcessEnv, fromFile: string[]): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !fromFile.includes(name)));
}

/** Never returns. The terminal must be restored already: the new process starts from scratch. */
export function restart(fromFile: string[]): never {
  const { file, args } = restartCommand();
  const env = restartEnv(process.env, fromFile);
  // Same pid, so whoever started the pane still watches the right process.
  if (process.execve) process.execve(file, [file, ...args], env);
  // Node before 22.15 and Bun cannot replace themselves: wait behind the new one.
  const { status, error } = spawnSync(file, args, { env, stdio: 'inherit' });
  if (error) throw error;
  process.exit(status ?? 1);
}
