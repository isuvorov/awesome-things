import { describe, expect, test } from 'bun:test';
import { createReadGate, type ReadGateOptions } from '../src/utils/read-gate.js';

/** Lets every already-resolved promise run its callbacks. */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

function setup(options: ReadGateOptions = {}) {
  let time = 0;
  const timers: Array<{ at: number; fn: () => void }> = [];
  const launches: string[] = [];
  const gate = createReadGate({
    burst: 2,
    refillMs: 5000,
    freshMs: 3000,
    ...options,
    now: () => time,
    delay: (fn, ms) => timers.push({ at: time + ms, fn }),
  });
  return {
    gate,
    launches,
    read: (script: string, value = `${script}#${launches.length}`) =>
      gate.read(script, async () => {
        launches.push(script);
        return value;
      }),
    async advance(ms: number) {
      time += ms;
      for (const timer of timers.splice(0)) {
        if (timer.at <= time) timer.fn();
        else timers.push(timer);
      }
      await settle();
    },
  };
}

describe('createReadGate', () => {
  test('the same read within freshMs is answered from memory', async () => {
    const { read, launches, advance } = setup();
    expect(await read('a')).toBe('a#0');
    await advance(2999);
    expect(await read('a')).toBe('a#0');
    await advance(1);
    expect(await read('a')).toBe('a#1');
    expect(launches).toEqual(['a', 'a']);
  });

  test('concurrent readers share one launch', async () => {
    const { read, launches } = setup();
    expect(await Promise.all([read('a'), read('a'), read('a')])).toEqual(['a#0', 'a#0', 'a#0']);
    expect(launches).toHaveLength(1);
  });

  test('out of budget a known script answers with its last value and refreshes in its turn', async () => {
    const { read, launches, advance } = setup();
    await read('a');
    await read('b');
    await advance(3000);
    expect(await read('a')).toBe('a#0');
    expect(launches).toEqual(['a', 'b']);
    await advance(2000);
    expect(launches).toEqual(['a', 'b', 'a']);
    expect(await read('a', 'unused')).toBe('a#2');
  });

  test('a first read waits for budget, ahead of refreshes nobody waits for', async () => {
    const { read, launches, advance } = setup();
    await read('a');
    await read('b');
    await advance(3000);
    await read('a');
    const first = read('new');
    await advance(2000);
    expect(launches).toEqual(['a', 'b', 'new']);
    expect(await first).toBe('new#2');
  });

  test('after a write nobody gets an older value, even from a read already under way', async () => {
    const { gate, launches } = setup({ burst: 10 });
    let finish!: (value: string) => void;
    const early = gate.read(
      'a',
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    gate.invalidate();
    const late = gate.read('a', async () => {
      launches.push('a');
      return 'after';
    });
    finish('before');
    expect(await early).toBe('before');
    expect(await late).toBe('after');
    expect(await gate.read('a', async () => 'unused')).toBe('after');
  });

  test('a failed read is not remembered, and the next one tries again', async () => {
    const { gate, read } = setup({ burst: 10 });
    await expect(
      gate.read('a', async () => {
        throw new Error('Things3 is closed');
      }),
    ).rejects.toThrow('closed');
    expect(await read('a')).toBe('a#0');
  });

  test('a failed background refresh drops the stale value instead of hiding the failure', async () => {
    const { gate, read, advance } = setup({ burst: 1 });
    await read('a');
    await advance(3000);
    const fail = async () => {
      throw new Error('Things3 is closed');
    };
    expect(await gate.read('a', fail)).toBe('a#0');
    await advance(2000);
    const next = gate.read('a', fail);
    next.catch(() => {});
    await advance(5000);
    await expect(next).rejects.toThrow('closed');
  });

  test('remembers a bounded number of scripts', async () => {
    const { read, launches } = setup({ burst: 10, maxEntries: 2 });
    for (const script of ['a', 'b', 'c', 'c', 'a']) await read(script);
    expect(launches).toEqual(['a', 'b', 'c', 'a']);
  });

  // The incident of 2026-12-26: ~1.4 launches a second, 305 834 ports, a dead login session.
  test('an hour of twenty panes costs the budget, not twenty times more, and none goes stale for long', async () => {
    const { read, launches, advance } = setup({ burst: 60 });
    const panes = Array.from({ length: 20 }, (_, i) => `project ${i}`);
    const last = new Map<string, number>();
    let oldest = 0;
    for (let second = 0; second < 3600; second += 5) {
      const before = launches.length;
      await Promise.all(panes.map((pane) => read(pane)));
      for (const pane of launches.slice(before)) last.set(pane, second);
      await advance(5000);
      for (const pane of launches.slice(before)) last.set(pane, second);
      for (const pane of panes) oldest = Math.max(oldest, second - last.get(pane)!);
    }
    // Ungated it is 20 × 720 = 14 400.
    expect(launches.length).toBeLessThanOrEqual(60 + 720);
    expect(oldest).toBeLessThanOrEqual(110);
  });
});
