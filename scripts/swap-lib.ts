/**
 * Puts a finished build in place: `lib-next/` becomes `lib/`.
 *
 * The user's `awesome-things`, the daemon and clabox's `plan` window all run this repo's `lib/`.
 * tsdown empties its output folder before it writes, so building straight into `lib/` left them
 * without a `cli.js` for a moment — a `plan` that came in that second was refused. Two renames
 * leave no such moment, and a build that failed never gets here: the old `lib/` stays.
 */
import { existsSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dir, '..');
const next = path.join(root, 'lib-next');
const lib = path.join(root, 'lib');
const old = path.join(root, 'lib-old');

if (!existsSync(path.join(next, 'cli.js'))) {
  console.error('swap-lib: lib-next/cli.js is missing, run `bun run build`');
  process.exit(1);
}
rmSync(old, { recursive: true, force: true });
if (existsSync(lib)) renameSync(lib, old);
renameSync(next, lib);
rmSync(old, { recursive: true, force: true });
