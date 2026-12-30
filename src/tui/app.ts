import { errorMessage } from '../server/errors.js';
import { stripAnsi, useColor } from '../server/logger.js';
import { type Action, parseKeys } from './keys.js';
import { trackChanges } from './marks.js';
import type { WatchSource } from './source.js';
import {
  PUSH_TITLE,
  restoreSequence,
  statusSequence,
  tabTitle,
  titleSequence,
} from './terminal.js';
import { type Frame, renderFrame, renderPlain, type WatchState } from './view.js';

export interface WatchOptions {
  /** Pause between the end of one fetch and the start of the next; 0 = only on `r`. */
  intervalMs: number;
  showDone?: boolean;
  showNotes?: boolean;
  /** Injected in tests. */
  stdin?: NodeJS.ReadStream;
  stdout?: NodeJS.WriteStream;
  now?: () => number;
  /** Signals that close the view cleanly; tests pass none. */
  signals?: NodeJS.Signals[];
  /** OSC 8 hyperlinks on a terminal (default on). */
  links?: boolean;
  /** The folder `watch` runs in, shown under a project's name. */
  folder?: string;
  /** Name the tab after what is watched and report #you todos to Rex (default on). */
  title?: boolean;
}

/** How the view was left: `restart` asks the caller to start the program anew in this pane. */
export type WatchEnd = 'quit' | 'restart';

/** Alternate screen, hidden cursor, no autowrap — the last column must not scroll the screen. */
const ENTER = '\x1b[?1049h\x1b[?25l\x1b[?7l\x1b[2J';
export const LEAVE = '\x1b[?7h\x1b[?25h\x1b[?1049l';
/** Synchronized output: terminals that know it paint a frame at once, the rest ignore it. */
const SYNC_START = '\x1b[?2026h';
const SYNC_END = '\x1b[?2026l';
/** Marks fade, done todos age out, a new day starts — between fetches too; the screen follows. */
const TICK_MS = 1000;

export function initialState(source: WatchSource, options: WatchOptions): WatchState {
  return {
    title: source.title,
    kind: source.kind,
    loading: true,
    intervalMs: options.intervalMs,
    showDone: options.showDone ?? false,
    showNotes: options.showNotes ?? false,
    scroll: 0,
    marks: new Map(),
    folder: options.folder,
  };
}

/**
 * Full-screen, read-only view that keeps itself up to date. Fetches never overlap: the next
 * one is scheduled when the previous one ends, so a slow AppleScript call stretches the cycle
 * instead of stacking calls. Keys stay live while a fetch runs.
 *
 * Without a terminal on both ends (a pipe, a redirect) it prints one frame and returns.
 */
export async function runWatch(source: WatchSource, options: WatchOptions): Promise<WatchEnd> {
  const stdin = options.stdin ?? process.stdin;
  const stdout = options.stdout ?? process.stdout;
  const now = options.now ?? Date.now;
  const signals = options.signals ?? ['SIGINT', 'SIGTERM', 'SIGHUP'];
  const state = initialState(source, options);

  state.links = false;
  if (!stdin.isTTY || !stdout.isTTY) {
    // A pipe has no `c` to bring them back: a script gets the whole list.
    state.showDone = options.showDone ?? true;
    state.todos = await source.fetch();
    state.title = source.title;
    state.kind = source.kind;
    state.notice = source.notice?.();
    state.loading = false;
    state.updatedAt = now();
    const text = renderPlain(state, stdout.columns || 80, now());
    stdout.write(`${useColor ? text : stripAnsi(text)}\n`);
    return 'quit';
  }

  state.links = options.links ?? true;
  const announce = options.title ?? true;
  return new Promise<WatchEnd>((resolve, reject) => {
    let closed = false;
    let told = '';
    let fetching = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let ticker: ReturnType<typeof setInterval> | undefined;
    let shown: string[] = [];
    let frame: Frame | undefined;

    const size = () => ({ columns: stdout.columns || 80, rows: stdout.rows || 24 });

    /** Repaints only the rows that changed; `full` clears first (resize, first paint). */
    function draw(full = false) {
      if (closed) return;
      frame = renderFrame(state, size(), now());
      state.scroll = frame.scroll;
      let out = full ? '\x1b[2J' : '';
      frame.lines.forEach((line, i) => {
        if (full || shown[i] !== line) out += `\x1b[${i + 1};1H\x1b[2K${line}`;
      });
      shown = frame.lines;
      if (out) stdout.write(SYNC_START + out + SYNC_END);
    }

    /** Tab title and program status — written only when they change, not on every tick. */
    function tell() {
      if (closed || !announce) return;
      // A notice means the folder has no project yet: an empty list, but not a finished plan.
      const todos = state.notice ? undefined : state.todos;
      const out =
        titleSequence(tabTitle(state.title, todos, now())) +
        statusSequence(state.title, state.todos, now());
      if (out === told) return;
      told = out;
      stdout.write(out);
    }

    async function refresh() {
      if (closed || fetching) return;
      fetching = true;
      clearTimeout(timer);
      state.loading = true;
      draw();
      try {
        const todos = await source.fetch();
        state.marks = trackChanges(state.todos, todos, state.marks, now());
        state.todos = todos;
        // A folder's project is found on the way: its name, link and notice can change.
        state.title = source.title;
        state.kind = source.kind;
        state.titleUrl = source.thingsUrl?.();
        state.notice = source.notice?.();
        state.error = undefined;
        state.updatedAt = now();
      } catch (err) {
        // Keep the last good list on screen; the status line says what went wrong.
        state.error = errorMessage(err);
      } finally {
        fetching = false;
        state.loading = false;
      }
      if (closed) return;
      draw();
      tell();
      if (state.intervalMs > 0) timer = setTimeout(kick, state.intervalMs);
    }

    function kick() {
      refresh().catch(fail);
    }

    function act(action: Action) {
      const page = Math.max(1, (frame?.bodyHeight ?? 1) - 1);
      const max = frame?.maxScroll ?? 0;
      switch (action) {
        case 'quit':
          close();
          return;
        case 'restart':
          close('restart');
          return;
        case 'refresh':
          kick();
          return;
        case 'up':
          state.scroll = Math.max(0, state.scroll - 1);
          break;
        case 'down':
          state.scroll = Math.min(max, state.scroll + 1);
          break;
        case 'pageUp':
          state.scroll = Math.max(0, state.scroll - page);
          break;
        case 'pageDown':
          state.scroll = Math.min(max, state.scroll + page);
          break;
        case 'top':
          state.scroll = 0;
          break;
        case 'bottom':
          state.scroll = max;
          break;
        case 'toggleDone':
          state.showDone = !state.showDone;
          break;
        case 'toggleNotes':
          state.showNotes = !state.showNotes;
          break;
      }
      draw();
    }

    const onData = (chunk: string | Buffer) => {
      try {
        for (const action of parseKeys(String(chunk))) {
          act(action);
          if (closed) return;
        }
      } catch (err) {
        fail(err);
      }
    };
    const onResize = () => draw(true);
    const onSignal = () => close();
    // Last resort: whatever kills the process, the user's shell must not stay invisible.
    const onExit = () => {
      if (!closed) stdout.write(LEAVE + (announce ? restoreSequence() : ''));
    };

    function teardown() {
      closed = true;
      clearTimeout(timer);
      clearInterval(ticker);
      stdin.off('data', onData);
      stdout.off('resize', onResize);
      for (const signal of signals) process.off(signal, onSignal);
      process.off('exit', onExit);
      try {
        stdin.setRawMode(false);
      } catch {
        // The terminal is already gone (SIGHUP) — nothing left to restore.
      }
      stdin.pause();
      stdout.write(LEAVE + (announce ? restoreSequence() : ''));
    }

    function close(end: WatchEnd = 'quit') {
      if (closed) return;
      teardown();
      resolve(end);
    }

    function fail(err: unknown) {
      if (closed) return;
      teardown();
      reject(err);
    }

    stdin.setRawMode(true);
    stdin.setEncoding('utf8');
    stdin.on('data', onData);
    stdin.resume();
    stdout.on('resize', onResize);
    for (const signal of signals) process.on(signal, onSignal);
    process.on('exit', onExit);
    stdout.write(ENTER + (announce ? PUSH_TITLE : ''));
    ticker = setInterval(() => {
      try {
        draw();
      } catch (err) {
        fail(err);
      }
    }, TICK_MS);
    draw(true);
    tell();
    kick();
  });
}
