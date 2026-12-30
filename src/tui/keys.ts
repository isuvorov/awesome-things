/** What a key press asks `watch` to do. */
export type Action =
  | 'quit'
  | 'restart'
  | 'refresh'
  | 'up'
  | 'down'
  | 'pageUp'
  | 'pageDown'
  | 'top'
  | 'bottom'
  | 'toggleDone'
  | 'toggleNotes';

/** Escape sequences of the keys we use, in both normal and application cursor mode. */
const SEQUENCES: ReadonlyArray<readonly [string, Action]> = [
  ['\x1b[A', 'up'],
  ['\x1bOA', 'up'],
  ['\x1b[B', 'down'],
  ['\x1bOB', 'down'],
  ['\x1b[5~', 'pageUp'],
  ['\x1b[6~', 'pageDown'],
  ['\x1b[H', 'top'],
  ['\x1bOH', 'top'],
  ['\x1b[1~', 'top'],
  ['\x1b[7~', 'top'],
  ['\x1b[F', 'bottom'],
  ['\x1bOF', 'bottom'],
  ['\x1b[4~', 'bottom'],
  ['\x1b[8~', 'bottom'],
  ['\x1b[15~', 'refresh'],
];

/**
 * Single keys. Raw mode turns Ctrl+C into a plain \x03 byte (Ctrl+R: \x12), so it has to be handled here.
 * The second half is the same keys on a Russian ЙЦУКЕН layout — switching the layout back
 * just to press `r` is not something anyone should have to do.
 */
const CHARS: Readonly<Record<string, Action>> = {
  q: 'quit',
  Q: 'quit',
  '\x03': 'quit',
  '\x04': 'quit',
  '\x12': 'restart',
  r: 'refresh',
  R: 'refresh',
  '\r': 'refresh',
  k: 'up',
  j: 'down',
  b: 'pageUp',
  ' ': 'pageDown',
  g: 'top',
  G: 'bottom',
  c: 'toggleDone',
  C: 'toggleDone',
  n: 'toggleNotes',
  N: 'toggleNotes',
  й: 'quit',
  Й: 'quit',
  к: 'refresh',
  К: 'refresh',
  л: 'up',
  о: 'down',
  и: 'pageUp',
  п: 'top',
  П: 'bottom',
  с: 'toggleDone',
  С: 'toggleDone',
  т: 'toggleNotes',
  Т: 'toggleNotes',
};

// biome-ignore lint/suspicious/noControlCharactersInRegex: matching escape sequences
const UNKNOWN_ESCAPE = /^\x1b(?:\[[0-9;?]*[ -/]*[@-~]|O.)?/;

/**
 * Every action in one chunk of raw stdin. A chunk can hold several keys (typing fast, a
 * paste), and unknown escape sequences are swallowed whole so their tail never reads as
 * letters — `\x1b[24~` must not turn into a stray `~`.
 */
export function parseKeys(chunk: string): Action[] {
  const actions: Action[] = [];
  let i = 0;
  while (i < chunk.length) {
    if (chunk[i] === '\x1b') {
      const known = SEQUENCES.find(([seq]) => chunk.startsWith(seq, i));
      if (known) {
        actions.push(known[1]);
        i += known[0].length;
        continue;
      }
      const unknown = UNKNOWN_ESCAPE.exec(chunk.slice(i));
      i += unknown ? unknown[0].length : 1;
      continue;
    }
    const ch = String.fromCodePoint(chunk.codePointAt(i)!);
    i += ch.length;
    const action = CHARS[ch];
    if (action) actions.push(action);
  }
  return actions;
}
