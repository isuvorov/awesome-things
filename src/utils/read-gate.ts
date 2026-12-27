/**
 * Caps how often a long-lived process may launch `osascript` to *read* Things3.
 *
 * Every `osascript` opens a WindowServer connection, and WindowServer's Mach port table is
 * finite (305 834 ports): on 2026-12-26 it filled up while `osascript` was being launched ~1.4
 * times a second, and macOS killed WindowServer with the whole login session. So the number of
 * launches must not depend on how many `things watch` panes are polling.
 *
 * - the same script within `freshMs` answers from memory, and concurrent callers share one launch;
 * - launches spend a budget: `burst` at once, then one per `refillMs`;
 * - out of budget, a script read before answers with its last value and refreshes when its turn
 *   comes; one never read (or read before a write) waits, ahead of those refreshes.
 *
 * Writes are not limited — they only `invalidate()`, so nobody reads a value older than a write.
 */
export interface ReadGateOptions {
  burst?: number;
  refillMs?: number;
  freshMs?: number;
  /** Remembered scripts; the oldest is dropped first. */
  maxEntries?: number;
  now?: () => number;
  delay?: (fn: () => void, ms: number) => void;
}

export interface ReadGate {
  read(script: string, launch: () => Promise<string>): Promise<string>;
  invalidate(): void;
}

interface Job {
  start(): void;
  promise: Promise<string>;
  launched: boolean;
  /** Somebody is waiting for this one — it goes before mere refreshes. */
  wanted: boolean;
}

export function createReadGate(options: ReadGateOptions = {}): ReadGate {
  const { burst = 60, refillMs = 5000, freshMs = 3000, maxEntries = 100 } = options;
  const now = options.now ?? Date.now;
  const delay = options.delay ?? ((fn, ms) => void setTimeout(fn, ms));

  const cache = new Map<string, { value: string; at: number }>();
  const jobs = new Map<string, Job>();
  const queue: Job[] = [];
  let budget = burst;
  let refilledAt = now();
  let generation = 0;
  let armed = false;

  function refill() {
    const earned = Math.floor((now() - refilledAt) / refillMs);
    if (earned <= 0) return;
    budget = Math.min(burst, budget + earned);
    refilledAt += earned * refillMs;
  }

  function pump() {
    refill();
    while (budget > 0 && queue.length > 0) {
      const wanted = queue.findIndex((job) => job.wanted);
      const [job] = queue.splice(Math.max(0, wanted), 1);
      budget--;
      job!.start();
    }
    if (queue.length === 0 || armed) return;
    armed = true;
    delay(
      () => {
        armed = false;
        pump();
      },
      Math.max(1, refilledAt + refillMs - now()),
    );
  }

  function enqueue(script: string, launch: () => Promise<string>): Job {
    const { promise, resolve, reject } = defer<string>();
    const job: Job = { promise, launched: false, wanted: false, start };
    // A refresh nobody waits for may fail; whoever does wait gets the same promise.
    promise.catch(() => {});

    async function start() {
      job.launched = true;
      const born = generation;
      try {
        const value = await launch();
        if (born === generation) remember(script, value);
        resolve(value);
      } catch (err) {
        // Serving the last good value forever would hide that Things3 is gone.
        if (born === generation) cache.delete(script);
        reject(err);
      } finally {
        if (jobs.get(script) === job) jobs.delete(script);
      }
    }

    jobs.set(script, job);
    queue.push(job);
    return job;
  }

  function remember(script: string, value: string) {
    cache.delete(script);
    cache.set(script, { value, at: now() });
    if (cache.size > maxEntries) cache.delete(cache.keys().next().value!);
  }

  return {
    async read(script, launch) {
      const hit = cache.get(script);
      if (hit && now() - hit.at < freshMs) return hit.value;
      const job = jobs.get(script) ?? enqueue(script, launch);
      if (!hit) job.wanted = true;
      pump();
      return hit && !job.launched ? hit.value : job.promise;
    },
    invalidate() {
      generation++;
      cache.clear();
      // A read already under way may have missed the write; one still queued will see it.
      for (const [script, job] of jobs) if (job.launched) jobs.delete(script);
    },
  };
}

/** `Promise.withResolvers` — Node has it only since 22. */
function defer<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
