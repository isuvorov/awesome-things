import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { appName } from '../config.js';
import type { StateSnapshot } from './state.js';

/**
 * The replayed account plus the log position it was replayed to. Without it every process
 * start — every CLI call — would download the whole history again, one page a second.
 */
export interface CloudSnapshot {
  version: 1;
  historyKey: string;
  /** Index of the first log entry not yet applied. */
  index: number;
  state: StateSnapshot;
}

export interface SnapshotStore {
  load(): CloudSnapshot | null;
  save(snapshot: CloudSnapshot): void;
}

/**
 * `~/.local/share/awesome-things/cloud/<hash of the email>.json`, next to the daemon logs.
 * `AWESOME_THINGS_CLOUD_CACHE` names the file outright; in a container point `XDG_DATA_HOME`
 * at a volume instead.
 */
export function cachePath(
  email: string,
  env: Record<string, string | undefined> = process.env,
  home: string = homedir(),
): string {
  if (env.AWESOME_THINGS_CLOUD_CACHE) return env.AWESOME_THINGS_CLOUD_CACHE;
  const hash = createHash('sha256').update(email.trim().toLowerCase()).digest('hex').slice(0, 16);
  return join(env.XDG_DATA_HOME || join(home, '.local', 'share'), appName, 'cloud', `${hash}.json`);
}

/** A file holding every todo of the account — so 0600, and written atomically. */
export function fileStore(path: string): SnapshotStore {
  return {
    load() {
      try {
        const data = JSON.parse(readFileSync(path, 'utf8')) as CloudSnapshot;
        return data?.version === 1 && data.state ? data : null;
      } catch {
        return null;
      }
    },
    save(snapshot) {
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
      const tmp = `${path}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify(snapshot), { mode: 0o600 });
      chmodSync(tmp, 0o600);
      renameSync(tmp, path);
    },
  };
}

export function memoryStore(initial: CloudSnapshot | null = null): SnapshotStore {
  let current = initial;
  return {
    load: () => current,
    save: (snapshot) => {
      current = snapshot;
    },
  };
}
