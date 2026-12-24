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

/**
 * The project of `dir`: one whose notes say `path: <dir>` (any area), else one in
 * `AGENT_AREA` named exactly like the folder. Open projects win over finished ones.
 */
export function findFolderProject(
  projects: ProjectItem[],
  dir: string,
  home: string = homedir(),
): ProjectItem | undefined {
  const folder = normalizePath(dir, home);
  const name = basename(folder);
  const ordered = [
    ...projects.filter((p) => p.status === 'open'),
    ...projects.filter((p) => p.status !== 'open'),
  ];
  return (
    ordered.find((p) => notePaths(p.notes ?? '', home).includes(folder)) ??
    ordered.find((p) => p.area === AGENT_AREA && p.name === name)
  );
}

/** What the pane says while the folder has no project yet. */
export function missingProjectNotice(dir: string, home: string = homedir()): string {
  const shown = tildify(normalizePath(dir, home), home);
  return (
    `No project for ${shown} in Things yet — watching for it. An agent creates one with ` +
    `life:agent-plan: area "${AGENT_AREA}", named "${basename(shown)}", "path: ${shown}" in its notes.`
  );
}
