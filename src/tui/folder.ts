import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import type { ProjectItem } from '../types.js';

/**
 * `things watch` with no arguments shows the project of the folder it runs in — the same
 * command in every terminal tab, each finding its own agent's plan.
 *
 * The binding is a line in the project's notes, written by the agent (skill `life:agent-plan`):
 *
 *     path: ~/projects/my-repo
 *
 * Without it, a project in the agents' area named exactly like the folder counts too.
 */

/** Where agents keep their projects — the owner's choice, see `life:agent-plan`. */
export const AGENT_AREA = 'AI Space';

/** The repository root above `dir` (a `.git` dir or file), or `dir` itself outside a repo. */
export function gitRoot(dir: string, exists: (path: string) => boolean = existsSync): string {
  let current = resolve(dir);
  for (;;) {
    if (exists(join(current, '.git'))) return current;
    const parent = dirname(current);
    if (parent === current) return resolve(dir);
    current = parent;
  }
}

/** `~/x/` → `/Users/me/x`: one spelling per folder, so two of them compare equal. */
export function normalizePath(path: string, home: string = homedir()): string {
  const expanded = path === '~' || path.startsWith('~/') ? home + path.slice(1) : path;
  return expanded.length > 1 ? expanded.replace(/\/+$/, '') : expanded;
}

/** `/Users/me/x` → `~/x` — for messages, never for matching. */
export function tildify(path: string, home: string = homedir()): string {
  return path === home || path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

/** Folders a project's notes name with `path: …` lines. */
export function notePaths(notes: string, home: string = homedir()): string[] {
  return [...notes.matchAll(/^\s*path:\s*(\S.*?)\s*$/gim)].map((m) => normalizePath(m[1]!, home));
}

/** `path` is `dir` itself or somewhere below it. */
const within = (path: string, dir: string) =>
  path === dir || path.startsWith(dir.endsWith('/') ? dir : `${dir}/`);

/**
 * The projects `watch` shows when started in `cwd`, inside the repo `root`. A path line is
 * not unique: a repo that hosts many works (a life manager) has one project per work, all
 * bound to it.
 *
 * 1. Every open project bound to `cwd` or to a folder below it — all works under this folder.
 * 2. Else the projects bound to the nearest folder above `cwd`, up to `root`.
 * 3. Else an open project in `AGENT_AREA` named like the repo folder (plans without a path line).
 *
 * Finished projects never count. Sorted by bound path, then name.
 */
export function findFolderProjects(
  projects: ProjectItem[],
  cwd: string,
  root: string = cwd,
  home: string = homedir(),
): ProjectItem[] {
  const here = normalizePath(cwd, home);
  const top = normalizePath(root, home);
  const open = projects.filter((p) => p.status === 'open');
  const bound = open
    .map((project) => ({ project, paths: notePaths(project.notes ?? '', home) }))
    .filter((b) => b.paths.length > 0);
  const sorted = (picked: typeof bound, near: string) =>
    picked
      .map((b) => ({ ...b, key: b.paths.find((path) => within(path, near)) ?? b.paths[0]! }))
      .sort((a, b) => a.key.localeCompare(b.key) || a.project.name.localeCompare(b.project.name))
      .map((b) => b.project);

  const below = bound.filter((b) => b.paths.some((path) => within(path, here)));
  if (below.length > 0) return sorted(below, here);

  for (let dir = here; within(dir, top); dir = dirname(dir)) {
    const at = bound.filter((b) => b.paths.includes(dir));
    if (at.length > 0) return sorted(at, dir);
    if (dir === top || dirname(dir) === dir) break;
  }

  const named = open.find((p) => p.area === AGENT_AREA && p.name === basename(top));
  return named ? [named] : [];
}

/** What the pane says while the folder has no project yet. */
export function missingProjectNotice(dir: string, home: string = homedir()): string {
  const shown = tildify(normalizePath(dir, home), home);
  return (
    `No project for ${shown} in Things yet \u2014 watching for it. An agent creates one with ` +
    `life:agent-plan: area "${AGENT_AREA}", "path: ${shown}" in its notes.`
  );
}
