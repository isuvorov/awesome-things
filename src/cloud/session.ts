import { cachePath, fileStore, type SnapshotStore } from './cache.js';
import {
  CloudError,
  CloudHttpError,
  CommitUncertainError,
  type RawItem,
  ThingsCloudClient,
} from './client.js';
import { CloudState } from './state.js';

/** A write: the events to commit plus whatever the caller wants back once they landed. */
export interface Mutation<T> {
  items: RawItem[];
  result: T;
}

/** Reads within this window reuse the last sync — an MCP turn fires several calls in a row. */
const FRESH_MS = 2000;
/** 409 OutdatedAncestor: another device committed first. Re-sync and rebuild, a few times. */
const OUTDATED_RETRIES = 3;

/**
 * One Things Cloud account: its history cursor and the replayed state, kept in step.
 * Every operation runs alone — a cursor and a state advanced by two calls at once would
 * no longer describe the same log.
 */
export class CloudSession {
  private state: CloudState | null = null;
  private historyKey = '';
  private index = 0;
  private syncedAt = 0;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly client: ThingsCloudClient,
    private readonly store: SnapshotStore,
    private readonly freshMs: number = FRESH_MS,
  ) {}

  private serialize<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn, fn);
    this.chain = run.catch(() => {});
    return run;
  }

  /** Runs `fn` against a state no older than FRESH_MS. */
  read<T>(fn: (state: CloudState) => T): Promise<T> {
    return this.serialize(async () => {
      await this.syncIfStale();
      return fn(this.state as CloudState);
    });
  }

  /**
   * Builds the events from a fresh state and commits them. On 409 the state is synced again
   * and `build` runs again — the events it produced may no longer fit the account.
   */
  write<T>(build: (state: CloudState) => Mutation<T>): Promise<T> {
    return this.serialize(async () => {
      await this.syncIfStale();
      for (let attempt = 0; ; attempt++) {
        const { items, result } = build(this.state as CloudState);
        if (items.length === 0) return result;
        // Prove the events replay cleanly before the server sees them.
        CloudState.from((this.state as CloudState).snapshot()).apply(clone(items));

        try {
          const head = await this.client.commit(this.historyKey, this.index, items);
          (this.state as CloudState).apply(clone(items));
          this.index = head;
          this.persist();
          return result;
        } catch (err) {
          if (err instanceof CloudHttpError && err.status === 409 && attempt < OUTDATED_RETRIES) {
            await this.sync();
            continue;
          }
          if (err instanceof CommitUncertainError) {
            const landed = await this.sync().catch(() => [] as RawItem[]);
            if (containsAll(landed, items)) return result;
            throw new CloudError(
              `${err.message}; the log does not show it — check Things before retrying`,
            );
          }
          throw err;
        }
      }
    });
  }

  private async syncIfStale(): Promise<void> {
    if (this.state && Date.now() - this.syncedAt < this.freshMs) return;
    await this.sync();
  }

  /** Brings the state up to the server head. Returns the events it applied. */
  private async sync(): Promise<RawItem[]> {
    if (!this.state) await this.open();
    try {
      return await this.pull();
    } catch (err) {
      // The account was reset in Things → Settings → Things Cloud: the old history is gone.
      if (!(err instanceof CloudHttpError && err.status === 404)) throw err;
      const key = await this.client.verify();
      if (key === this.historyKey) throw err;
      this.reset(key);
      return await this.pull();
    }
  }

  /** Verifies the credentials once per process; the cache is used only for the same history. */
  private async open(): Promise<void> {
    const key = await this.client.verify();
    const cached = this.store.load();
    if (cached && cached.historyKey === key) {
      this.state = CloudState.from(cached.state);
      this.historyKey = key;
      this.index = cached.index;
      return;
    }
    this.reset(key);
  }

  private reset(historyKey: string): void {
    this.state = new CloudState();
    this.historyKey = historyKey;
    this.index = 0;
  }

  /** Fetches every page into a scratch list; the live state moves only once all of it decoded. */
  private async pull(): Promise<RawItem[]> {
    const delta: RawItem[] = [];
    let index = this.index;
    for (;;) {
      const page = await this.client.items(this.historyKey, index);
      delta.push(...page.items);
      const stalled = page.next === index;
      index = page.next;
      if (stalled || index >= page.current) break;
    }
    if (delta.length > 0) {
      (this.state as CloudState).apply(delta);
    }
    const moved = index !== this.index;
    this.index = index;
    if (moved) this.persist();
    this.syncedAt = Date.now();
    return delta;
  }

  private persist(): void {
    try {
      this.store.save({
        version: 1,
        historyKey: this.historyKey,
        index: this.index,
        state: (this.state as CloudState).snapshot(),
      });
    } catch {
      // A read-only cache directory costs a full download next start, not a failed call.
    }
  }
}

function clone(items: RawItem[]): RawItem[] {
  return JSON.parse(JSON.stringify(items)) as RawItem[];
}

function containsAll(delta: RawItem[], expected: RawItem[]): boolean {
  const seen = new Set(delta.map((d) => `${d.uuid}|${d.e}|${d.t}`));
  return expected.every((e) => seen.has(`${e.uuid}|${e.e}|${e.t}`));
}

let shared: CloudSession | null = null;

/**
 * The process-wide session, built from `AWESOME_THINGS_CLOUD_EMAIL` / `_PASSWORD`.
 * Tests inject their own with `setCloudSession`.
 */
export function cloudSession(env: Record<string, string | undefined> = process.env): CloudSession {
  if (shared) return shared;
  const email = env.AWESOME_THINGS_CLOUD_EMAIL?.trim();
  const password = env.AWESOME_THINGS_CLOUD_PASSWORD;
  if (!email || !password) {
    throw new Error(
      'The cloud backend needs a Things Cloud account: set AWESOME_THINGS_CLOUD_EMAIL and ' +
        'AWESOME_THINGS_CLOUD_PASSWORD (or "cloud": {"email", "password"} in config.json)',
    );
  }
  shared = new CloudSession(
    new ThingsCloudClient(email, password),
    fileStore(cachePath(email, env)),
  );
  return shared;
}

export function setCloudSession(session: CloudSession | null): void {
  shared = session;
}
