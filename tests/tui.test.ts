import { describe, expect, test } from 'bun:test';
import { EventEmitter } from 'node:events';
import { findUrls } from '../src/server/markdown.js';
import { LEAVE, runWatch } from '../src/tui/app.js';
import {
  AGENT_AREA,
  findFolderProjects,
  gitRoot,
  missingProjectNotice,
  normalizePath,
  notePaths,
  tildify,
} from '../src/tui/folder.js';
import { parseKeys } from '../src/tui/keys.js';
import { liveMark, MARK_MS, type Marks, trackChanges } from '../src/tui/marks.js';
import { restartCommand, restartEnv } from '../src/tui/restart.js';
import {
  createSource,
  httpReader,
  LOCAL_DOWN_HINT,
  parseMcpUrl,
  REMOTE_DOWN_HINT,
  resolveEndpoint,
  type WatchSource,
} from '../src/tui/source.js';
import {
  base64Utf8,
  POP_TITLE,
  PUSH_TITLE,
  restoreSequence,
  statusSequence,
  tabTitle,
  titleSequence,
} from '../src/tui/terminal.js';
import { clip, hyperlink, stripEscapes, textWidth, truncate, wrap } from '../src/tui/text.js';
import {
  bodyLines,
  localDay,
  renderFrame,
  renderPlain,
  shortPath,
  thingsUrl,
  urlLabel,
  type WatchState,
} from '../src/tui/view.js';
import type { ProjectItem, TodoItem } from '../src/types.js';

// Colours and hyperlinks both — what is left is what the terminal shows.
const stripAnsi = stripEscapes;

const todo = (id: string, name: string, overrides: Partial<TodoItem> = {}): TodoItem => ({
  id,
  name,
  status: 'open',
  notes: '',
  dueDate: '',
  tags: '',
  project: '',
  ...overrides,
});

const NOW = new Date(2026, 11, 23, 12, 0, 0).getTime();

const state = (overrides: Partial<WatchState> = {}): WatchState => ({
  title: 'Agent',
  kind: 'project',
  loading: false,
  intervalMs: 5000,
  showDone: true,
  showNotes: false,
  scroll: 0,
  marks: new Map(),
  updatedAt: NOW - 3000,
  todos: [],
  ...overrides,
});

// ── text ────────────────────────────────────────────────────────

describe('textWidth', () => {
  test('Latin and Cyrillic are one column a character', () => {
    expect(textWidth('milk')).toBe(4);
    expect(textWidth('молоко')).toBe(6);
  });

  test('emoji and CJK take two columns', () => {
    expect(textWidth('🚀')).toBe(2);
    expect(textWidth('日本')).toBe(4);
    expect(textWidth('👍🏽')).toBe(2);
  });

  test('combining marks take none, emoji presentation turns a symbol wide', () => {
    expect(textWidth('e\u0301')).toBe(1);
    expect(textWidth('\u2600')).toBe(1);
    expect(textWidth('\u2600\uFE0F')).toBe(2);
  });
});

describe('truncate', () => {
  test('keeps what fits and ends with an ellipsis', () => {
    expect(truncate('Buy milk', 20)).toBe('Buy milk');
    expect(truncate('Buy milk', 5)).toBe('Buy \u2026');
    expect(textWidth(truncate('🚀🚀🚀', 4))).toBeLessThanOrEqual(4);
    expect(truncate('anything', 0)).toBe('');
  });
});

describe('wrap', () => {
  test('breaks on words and collapses whitespace', () => {
    expect(wrap('one  two three', 8)).toEqual(['one two', 'three']);
  });

  test('hard-breaks a word wider than the line', () => {
    expect(wrap('abcdefghij', 4)).toEqual(['abcd', 'efgh', 'ij']);
  });

  test('an empty name is one empty line', () => {
    expect(wrap('   ', 10)).toEqual(['']);
  });

  test('no line is wider than asked, emoji included', () => {
    for (const line of wrap('Подсветка 🚀 изменений 🚀🚀 в панели', 7)) {
      expect(textWidth(line)).toBeLessThanOrEqual(7);
    }
  });
});

describe('clip', () => {
  test('escape sequences cost nothing and survive', () => {
    const red = '\x1b[31mred\x1b[39m';
    expect(clip(red, 10)).toBe(red);
  });

  test('a cut line ends with a full reset', () => {
    const out = clip('\x1b[31mlong red text\x1b[39m', 4);
    expect(stripAnsi(out)).toBe('long');
    expect(out.endsWith('\x1b[0m')).toBe(true);
  });
});

// ── marks ───────────────────────────────────────────────────────

describe('trackChanges', () => {
  const base = [todo('a', 'Alpha'), todo('b', 'Beta')];

  test('the first load marks nothing', () => {
    expect(trackChanges(undefined, base, new Map(), NOW).size).toBe(0);
  });

  test('new, done, reopened and changed todos are marked', () => {
    const prev = [...base, todo('c', 'Gamma', { status: 'completed' }), todo('d', 'Delta')];
    const next = [
      todo('a', 'Alpha', { status: 'completed' }),
      todo('b', 'Beta renamed'),
      todo('c', 'Gamma'),
      todo('d', 'Delta'),
      todo('e', 'Epsilon'),
    ];
    const marks = trackChanges(prev, next, new Map(), NOW);
    expect(marks.get('a')?.kind).toBe('done');
    expect(marks.get('b')?.kind).toBe('changed');
    expect(marks.get('c')?.kind).toBe('reopened');
    expect(marks.has('d')).toBe(false);
    expect(marks.get('e')).toEqual({ kind: 'new', at: NOW });
  });

  test('cancelling counts as done', () => {
    const marks = trackChanges(base, [todo('a', 'Alpha', { status: 'canceled' })], new Map(), NOW);
    expect(marks.get('a')?.kind).toBe('done');
  });

  test('an unchanged todo keeps its mark until it expires', () => {
    const marks: Marks = new Map([['a', { kind: 'new', at: NOW }]]);
    expect(trackChanges(base, base, marks, NOW + 1000).get('a')?.kind).toBe('new');
    expect(trackChanges(base, base, marks, NOW + MARK_MS).has('a')).toBe(false);
  });

  test('a todo that is gone loses its mark', () => {
    const marks: Marks = new Map([['b', { kind: 'new', at: NOW }]]);
    expect(trackChanges(base, [base[0]!], marks, NOW).has('b')).toBe(false);
  });

  test('liveMark ignores expired marks', () => {
    const marks: Marks = new Map([['a', { kind: 'new', at: NOW }]]);
    expect(liveMark(marks, 'a', NOW + 1)?.kind).toBe('new');
    expect(liveMark(marks, 'a', NOW + MARK_MS)).toBeUndefined();
  });
});

// ── keys ────────────────────────────────────────────────────────

describe('parseKeys', () => {
  test('letters, Ctrl+C and F5', () => {
    expect(parseKeys('r')).toEqual(['refresh']);
    expect(parseKeys('q')).toEqual(['quit']);
    expect(parseKeys('\x03')).toEqual(['quit']);
    expect(parseKeys('\x1b[15~')).toEqual(['refresh']);
    expect(parseKeys('\x12')).toEqual(['restart']);
  });

  test('arrows in both cursor modes, paging, home and end', () => {
    expect(parseKeys('\x1b[A\x1bOB')).toEqual(['up', 'down']);
    expect(parseKeys('\x1b[5~\x1b[6~')).toEqual(['pageUp', 'pageDown']);
    expect(parseKeys('\x1b[H\x1b[F')).toEqual(['top', 'bottom']);
  });

  test('the same keys work on a Russian layout', () => {
    expect(parseKeys('кйсто')).toEqual(['refresh', 'quit', 'toggleDone', 'toggleNotes', 'down']);
  });

  test('several keys in one chunk, unknown keys and sequences ignored', () => {
    expect(parseKeys('jjx')).toEqual(['down', 'down']);
    expect(parseKeys('\x1b[24~r')).toEqual(['refresh']);
    expect(parseKeys('\x1b')).toEqual([]);
  });
});

// ── view ────────────────────────────────────────────────────────

describe('helpers', () => {
  test('localDay', () => {
    expect(localDay(NOW)).toBe('2026-12-23');
  });
});

describe('bodyLines', () => {
  const plain = (s: WatchState, width = 40) => bodyLines(s, width, NOW).map(stripAnsi);

  test('open todos first, done ones under a rule', () => {
    const lines = plain(
      state({
        todos: [
          todo('1', 'Done one', { status: 'completed' }),
          todo('2', 'Open one'),
          todo('3', 'Dropped', { status: 'canceled' }),
        ],
      }),
    );
    expect(lines[0]).toBe(' \u25CB Open one');
    expect(lines[2]).toStartWith('\u2500\u2500 done \u00B7 1 \u00B7 1 canceled ');
    expect(lines[3]).toBe(' \u2713 Done one');
    expect(lines[4]).toBe(' \u2717 Dropped');
  });

  test('only what was done in the last hour stays, newest first', () => {
    const ago = (minutes: number) => ({
      status: 'completed',
      completedAt: new Date(NOW - minutes * 60_000).toISOString(),
    });
    const todos = [
      todo('1', 'Open one'),
      todo('2', 'Half an hour ago', ago(30)),
      todo('3', 'Just now', ago(0)),
      todo('4', 'Too old', ago(60)),
      todo('5', 'Older server', { status: 'completed' }),
    ];
    expect(plain(state({ showDone: false, todos })).slice(1)).toEqual([
      '',
      expect.stringMatching(/^\u2500\u2500 done in the last hour \u00B7 2 /),
      ' \u2713 Just now',
      ' \u2713 Half an hour ago',
    ]);
    // Nothing fresh: not a word about the rest, the header counts them.
    expect(plain(state({ showDone: false, todos: todos.slice(3) }))).toEqual([' nothing open']);
    expect(plain(state({ showDone: true, todos })).join('\n')).toContain('Too old');
  });

  test('empty and not yet loaded', () => {
    expect(plain(state({ todos: [] }))).toEqual([' no todos']);
    expect(plain(state({ todos: undefined, loading: true }))).toEqual([' loading\u2026']);
  });

  test('a failed first load shows the error in the body', () => {
    expect(plain(state({ todos: undefined, error: 'Project not found' }))[0]).toContain(
      'Project not found',
    );
  });

  test('due date, tags, notes, and the project only outside a project', () => {
    const t = todo('1', 'Ship it', {
      dueDate: '2026-12-24',
      tags: 'agent, cli',
      project: 'Launch',
      notes: '\nfirst note line\nsecond',
    });
    expect(plain(state({ todos: [t] }))[1]).toBe('   \u2691 2026-12-24  #agent #cli');
    expect(plain(state({ kind: 'list', todos: [t] }))[1]).toBe(
      '   \u2691 2026-12-24  Launch  #agent #cli',
    );
    expect(plain(state({ showNotes: true, todos: [t] }))[2]).toBe('   first note line');
  });

  test('an overdue deadline is red, today is yellow', () => {
    const lines = bodyLines(
      state({
        todos: [
          todo('1', 'Late', { dueDate: '2026-12-01' }),
          todo('2', 'Now', { dueDate: '2026-12-23' }),
        ],
      }),
      40,
      NOW,
    );
    expect(lines[1]).toContain('\x1b[31m');
    expect(lines[3]).toContain('\x1b[33m');
  });

  test('a fresh change gets a gutter mark', () => {
    const marks: Marks = new Map([['1', { kind: 'new', at: NOW }]]);
    expect(plain(state({ marks, todos: [todo('1', 'Fresh')] }))[0]).toBe('\u258D\u25CB Fresh');
  });

  test('long names wrap under the name, not under the icon', () => {
    const lines = plain(state({ todos: [todo('1', 'one two three four five')] }), 12);
    expect(lines).toEqual([' \u25CB one two', '   three', '   four five']);
  });
});

describe('now and you tags', () => {
  const plain = (s: WatchState, width = 44) => bodyLines(s, width, NOW).map(stripAnsi);

  test('what waits for the owner goes first, under its own rule, with its note', () => {
    const lines = plain(
      state({
        todos: [
          todo('1', 'Write the docs', { tags: 'now' }),
          todo('2', 'Sign and push', { tags: 'you, git', notes: 'git rebase -f -S origin/main' }),
          todo('3', 'Ship the skill'),
        ],
      }),
    );
    expect(lines[0]).toStartWith('\u2500\u2500 waiting for you \u00B7 1 ');
    expect(lines[1]).toBe(' \u265B Sign and push');
    expect(lines[2]).toBe('   #git');
    expect(lines[3]).toBe('   git rebase -f -S origin/main');
    expect(lines[4]).toBe('');
    expect(lines[5]).toBe(' \u25B6 Write the docs');
    expect(lines[6]).toBe(' \u25CB Ship the skill');
  });

  test('each state has its own name colour', () => {
    const lines = bodyLines(
      state({
        todos: [
          todo('1', 'Waits', { tags: 'you' }),
          todo('2', 'Runs', { tags: 'now' }),
          todo('3', 'Later', { tags: 'cli' }),
          todo('4', 'Over', { status: 'completed', tags: 'now' }),
        ],
      }),
      44,
      NOW,
    );
    const line = (name: string) => lines.find((l) => l.includes(name))!;
    expect(line('Waits')).toEndWith('\x1b[1mWaits\x1b[22m');
    expect(line('Runs')).toEndWith('\x1b[1m\x1b[33mRuns\x1b[39m\x1b[22m');
    expect(line('Later')).toEndWith('\x1b[36mLater\x1b[39m');
    expect(line('Over')).toEndWith('\x1b[2mOver\x1b[22m');
    expect(line('#cli')).not.toContain('\x1b[36m');
  });

  test('tags match in any case, and you wins over now', () => {
    const lines = plain(state({ todos: [todo('1', 'Both', { tags: 'NOW, You' })] }));
    expect(lines[1]).toBe(' \u265B Both');
    expect(lines).toHaveLength(2);
  });

  test('a done todo loses its signal: no section, no icon, no tag', () => {
    const lines = plain(
      state({ todos: [todo('1', 'Pushed', { status: 'completed', tags: 'you' })] }),
    );
    expect(lines.join('\n')).not.toContain('waiting for you');
    expect(lines).toContain(' \u2713 Pushed');
  });

  test('the header counts what waits for the owner', () => {
    const frame = renderFrame(
      state({
        todos: [
          todo('1', 'A', { tags: 'you' }),
          todo('2', 'B'),
          todo('3', 'C', { status: 'completed' }),
        ],
      }),
      { columns: 60, rows: 8 },
      NOW,
    );
    expect(stripAnsi(frame.lines[0]!)).toEndWith('2 open \u00B7 1 for you \u00B7 1 done');
    expect(frame.lines[0]).toContain('\x1b[35m');
  });
});

describe('todos put off to a later day', () => {
  const plain = (s: WatchState, width = 44) => bodyLines(s, width, NOW).map(stripAnsi);

  test('a crown for a later day leaves the waiting block for "later", soonest first', () => {
    const lines = plain(
      state({
        todos: [
          todo('1', 'Glue the pad', { tags: 'you', when: '2026-12-30', notes: 'Shall I?' }),
          todo('2', 'Answer now', { tags: 'you' }),
          todo('3', 'Write the docs'),
          todo('4', 'Call the shop', { when: '2026-12-24' }),
          todo('5', 'Parse', { status: 'completed', when: '2026-12-30' }),
        ],
      }),
    );
    expect(lines[0]).toStartWith('\u2500\u2500 waiting for you \u00B7 1 ');
    expect(lines.slice(1, 5)).toEqual([' \u265B Answer now', '', ' \u25CB Write the docs', '']);
    expect(lines[5]).toStartWith('\u2500\u2500 later \u00B7 2 ');
    expect(lines.slice(6, 11)).toEqual([
      ' \u25CB Call the shop',
      '   \u25F7 Thu 2026-12-24',
      ' \u265B Glue the pad',
      '   \u25F7 Wed 2026-12-30',
      '',
    ]);
    expect(lines[11]).toStartWith('\u2500\u2500 done \u00B7 1 ');
    expect(lines.at(-1)).toBe(' \u2713 Parse');
  });

  test('on the day itself, and after it, the crown burns again', () => {
    for (const when of ['2026-12-23', '2026-12-01', '', undefined]) {
      const lines = plain(state({ todos: [todo('1', 'Pay', { tags: 'you', when })] }));
      expect(lines[0]).toStartWith('\u2500\u2500 waiting for you \u00B7 1 ');
      expect(lines.join('\n')).not.toContain('later');
    }
  });

  test('a todo in Today gets a sun, except in the Today list itself', () => {
    const todos = [
      todo('1', 'Order the disk', { tags: 'you', when: '2026-12-23' }),
      todo('2', 'Left from yesterday', { when: '2026-12-22' }),
      todo('3', 'Any day', { when: '' }),
      todo('4', 'Tomorrow', { when: '2026-12-24' }),
      todo('5', 'Over', { status: 'completed', when: '2026-12-23' }),
    ];
    const lines = plain(state({ todos }));
    expect(lines).toContain(' \u265B \u2600 Order the disk');
    expect(lines).toContain(' \u25CB \u2600 Left from yesterday');
    expect(lines).toContain(' \u25CB Any day');
    expect(lines).toContain(' \u25CB Tomorrow');
    expect(lines).toContain(' \u2713 Over');
    expect(plain(state({ kind: 'list', title: 'Today', todos })).join('\n')).not.toContain(
      '\u2600',
    );
    // The sun takes two columns of the first line only, the rest hangs under it as before.
    expect(plain(state({ todos: todos.slice(0, 1) }), 14).slice(1, 3)).toEqual([
      ' \u265B \u2600 Order the',
      '   disk',
    ]);
  });

  test('the step in progress is never put off, a crown on it is', () => {
    const now = plain(state({ todos: [todo('1', 'Run', { tags: 'now', when: '2026-12-30' })] }));
    expect(now).toEqual([' \u25B6 Run']);
    const both = plain(
      state({ todos: [todo('1', 'Ask', { tags: 'now, you', when: '2026-12-30' })] }),
    );
    expect(both[0]).toStartWith('\u2500\u2500 later \u00B7 1 ');
  });

  test('the header does not count it as waiting', () => {
    const frame = renderFrame(
      state({ todos: [todo('1', 'A', { tags: 'you', when: '2026-12-30' })] }),
      { columns: 60, rows: 8 },
      NOW,
    );
    expect(stripAnsi(frame.lines[0]!)).toEndWith(' 1 later');
  });

  test('across a folder it names the project and leaves the project block', () => {
    const lines = plain(
      state({
        kind: 'folder',
        todos: [
          todo('1', 'Now', { project: 'NAS' }),
          todo('2', 'Then', { project: 'NAS', when: '2026-12-30' }),
        ],
      }),
    );
    expect(lines[0]).toStartWith('\u2500\u2500 NAS \u00B7 1 ');
    expect(lines.at(-1)).toBe('   \u25F7 Wed 2026-12-30  NAS');
  });

  test('putting a todo off is a change worth a mark', () => {
    const before = todo('1', 'A', { tags: 'you' });
    const marks = trackChanges([before], [{ ...before, when: '2026-12-30' }], new Map(), NOW);
    expect(marks.get('1')?.kind).toBe('changed');
    // An older server answers without the field: that is not a change.
    expect(trackChanges([before], [{ ...before, when: '' }], new Map(), NOW).size).toBe(0);
  });
});

describe('every state Things has', () => {
  const plain = (s: WatchState, width = 44) => bodyLines(s, width, NOW).map(stripAnsi);
  const head = (todos: TodoItem[], columns = 60, title = 'Agent') =>
    stripAnsi(renderFrame(state({ title, todos }), { columns, rows: 8 }, NOW).lines[0]!);
  const closed = (count: number, status: string) =>
    Array.from({ length: count }, (_, i) => todo(`${status}${i}`, `${status} ${i}`, { status }));

  test('Someday is its own block, dashed and gray, after what has a day', () => {
    const todos = [
      todo('1', 'Rent a server', { someday: true, when: '' }),
      todo('2', 'Write the docs'),
      todo('3', 'Call the shop', { when: '2026-12-24' }),
      todo('4', 'Buy a domain', { someday: true, tags: 'you' }),
    ];
    const lines = plain(state({ todos }));
    expect(lines.slice(0, 2)).toEqual([' \u25CB Write the docs', '']);
    expect(lines[2]).toStartWith('\u2500\u2500 later \u00B7 1 ');
    expect(lines[5]).toBe('');
    expect(lines[6]).toStartWith('\u2500\u2500 someday \u00B7 2 ');
    expect(lines.slice(7)).toEqual([' \u25CC Rent a server', ' \u265B Buy a domain']);
    expect(lines.join('\n')).not.toContain('waiting for you');
    const raw = bodyLines(state({ todos }), 44, NOW).find((l) => l.includes('Rent a server'))!;
    expect(raw).toEndWith('\x1b[90mRent a server\x1b[39m');
  });

  test('the step in progress is drawn as such even in Someday', () => {
    const lines = plain(state({ todos: [todo('1', 'Run', { tags: 'now', someday: true })] }));
    expect(lines).toEqual([' \u25B6 Run']);
  });

  test('This Evening gets a moon, today only, and in the Today list too', () => {
    const todos = [
      todo('1', 'Call mom', { when: '2026-12-23', evening: true }),
      todo('2', 'Left from yesterday', { when: '2026-12-22', evening: true }),
    ];
    expect(plain(state({ todos }))).toEqual([
      ' \u25CB \u263E Call mom',
      ' \u25CB \u2600 Left from yesterday',
    ]);
    expect(plain(state({ kind: 'list', title: 'Today', todos }))).toEqual([
      ' \u25CB \u263E Call mom',
      ' \u25CB Left from yesterday',
    ]);
  });

  test('canceled is counted apart from done', () => {
    const todos = [...closed(2, 'completed'), ...closed(1, 'canceled')];
    const lines = plain(state({ todos }));
    expect(lines[0]).toStartWith('\u2500\u2500 done \u00B7 2 \u00B7 1 canceled ');
    expect(lines.at(-1)).toBe(' \u2717 canceled 0');
    expect(plain(state({ todos: closed(1, 'canceled') }))[0]).toStartWith(
      '\u2500\u2500 canceled \u00B7 1 ',
    );
    const at = new Date(NOW - 60_000).toISOString();
    const fresh = todos.map((t) => ({ ...t, completedAt: at }));
    expect(plain(state({ showDone: false, todos: fresh }), 60).join('\n')).toContain(
      '\u2500\u2500 done in the last hour \u00B7 2 \u00B7 1 canceled ',
    );
  });

  test('the header: a plan with one Someday todo left is not open work', () => {
    const todos = [
      todo('1', 'Rent a server', { someday: true }),
      ...closed(27, 'completed'),
      ...closed(2, 'canceled'),
    ];
    expect(head(todos)).toEndWith(' 1 someday \u00B7 27 done \u00B7 2 canceled');
    expect(head(closed(3, 'completed'))).toEndWith(' 0 open \u00B7 3 done');
  });

  test('the header: what the blocks say anyway gives way to the title', () => {
    const todos = [
      todo('1', 'A', { tags: 'you' }),
      todo('2', 'B', { when: '2026-12-30' }),
      todo('3', 'C', { someday: true }),
      ...closed(1, 'completed'),
      ...closed(1, 'canceled'),
    ];
    const full =
      '1 open \u00B7 1 for you \u00B7 1 later \u00B7 1 someday \u00B7 1 done \u00B7 1 canceled';
    expect(head(todos, 80)).toEndWith(` ${full}`);
    expect(head(todos, 60, 'A rather long project name')).toBe(
      '\u25B8 A rather long project name     1 open \u00B7 1 for you \u00B7 1 done',
    );
  });

  test('moving a todo to Someday or to the evening is a change worth a mark', () => {
    const before = todo('1', 'A', { when: '' });
    for (const after of [{ someday: true as const }, { evening: true as const }]) {
      const marks = trackChanges([before], [{ ...before, ...after }], new Map(), NOW);
      expect(marks.get('1')?.kind).toBe('changed');
    }
  });

  test('the tab: Someday is neither open work nor a call for the owner', () => {
    const todos = [todo('1', 'Rent a server', { someday: true, tags: 'you' })];
    expect(tabTitle('Agent', todos, NOW)).toBe('\u2705 Agent');
    expect(statusSequence('Agent', todos, NOW)).toContain('state=clear');
  });
});

describe('renderFrame', () => {
  const many = Array.from({ length: 30 }, (_, i) => todo(String(i), `Todo ${i}`));

  test('exactly the terminal size, nothing wider', () => {
    for (const columns of [12, 30, 44, 120]) {
      const frame = renderFrame(
        state({ title: 'Очень длинное название проекта 🚀', todos: many }),
        { columns, rows: 10 },
        NOW,
      );
      expect(frame.lines).toHaveLength(10);
      for (const line of frame.lines)
        expect(textWidth(stripAnsi(line))).toBeLessThanOrEqual(columns);
    }
  });

  test('header counts and footer status', () => {
    const frame = renderFrame(
      state({ todos: [todo('1', 'A'), todo('2', 'B', { status: 'completed' })] }),
      { columns: 60, rows: 8 },
      NOW,
    );
    const lines = frame.lines.map(stripAnsi);
    expect(lines[0]).toStartWith('\u25B8 Agent');
    expect(lines[0]).toEndWith('1 open \u00B7 1 done');
    // All is well: only the keys, no clock and no light.
    expect(lines.at(-1)!.trim()).toBe('r refresh  ^R reload  c done  n notes  q quit');
  });

  test('scrolling is clamped and not counted in the status line', () => {
    const frame = renderFrame(state({ todos: many, scroll: 999 }), { columns: 40, rows: 10 }, NOW);
    expect(frame.bodyHeight).toBe(7);
    expect(frame.maxScroll).toBe(23);
    expect(frame.scroll).toBe(23);
    expect(stripAnsi(frame.lines[2]!)).toBe(' \u25CB Todo 23');
    expect(stripAnsi(frame.lines.at(-1)!).trim()).toBe('r refresh  c done  n notes  q quit');
  });

  test('loading, errors and manual mode in the status line', () => {
    const status = (s: Partial<WatchState>) =>
      stripAnsi(renderFrame(state(s), { columns: 80, rows: 5 }, NOW).lines.at(-1)!);
    // A routine refresh is not news; an error stays while the next try is on its way.
    expect(status({ loading: true }).trim()).toBe('r refresh  ^R reload  c done  n notes  q quit');
    expect(status({ loading: true, error: 'HTTP 500' })).toStartWith('\u2717 HTTP 500');
    expect(status({ loading: true, updatedAt: undefined })).toStartWith('\u27F3 loading');
    expect(status({ error: 'HTTP 500' })).toStartWith('\u2717 HTTP 500');
    expect(status({ intervalMs: 0 })).toStartWith('manual');
  });

  test('only the first load is yellow', () => {
    const status = (s: Partial<WatchState>) =>
      renderFrame(state({ loading: true, ...s }), { columns: 80, rows: 5 }, NOW).lines.at(-1)!;
    expect(status({ updatedAt: undefined })).toStartWith('\x1b[33m\u27F3 loading');
    expect(status({})).not.toContain('\x1b[33m');
  });

  test('a narrow pane drops hints before it drops the status', () => {
    const last = (columns: number) =>
      stripAnsi(renderFrame(state({ error: 'down' }), { columns, rows: 5 }, NOW).lines.at(-1)!);
    expect(last(22)).toStartWith('\u2717 down');
    expect(last(22)).toEndWith('r \u21BB  q quit');
    expect(last(9)).toBe('\u2717 down');
  });

  test('tiny terminals still get a frame', () => {
    expect(renderFrame(state(), { columns: 40, rows: 1 }, NOW).lines).toHaveLength(1);
    expect(renderFrame(state(), { columns: 40, rows: 2 }, NOW).lines).toHaveLength(2);
  });
});

describe('the folder under the header', () => {
  const rule = (s: Partial<WatchState>, columns = 40) =>
    renderFrame(state(s), { columns, rows: 6 }, NOW).lines[1]!;

  test('stands in the rule and takes no row from the todos', () => {
    const line = stripAnsi(rule({ folder: '~/projects/my-repo' }));
    expect(line).toBe(`\u2500\u2500 ~/projects/my-repo ${'\u2500'.repeat(18)}`);
    expect(textWidth(line)).toBe(40);
  });

  test('dim when the title names the folder, bright when it does not', () => {
    const folder = '~/projects/my-repo';
    expect(rule({ folder, title: 'my-repo' })).toContain(`\x1b[2m${folder}`);
    expect(rule({ folder, title: 'Fix the login' })).toContain(` ${folder} `);
  });

  test('a long path loses its start, not the folder name', () => {
    const folder = '~/projects/clients/acme/web-app';
    expect(shortPath(folder, 40)).toBe(folder);
    expect(shortPath(folder, 20)).toBe('\u2026/acme/web-app');
    expect(shortPath(folder, 9)).toBe('\u2026/web-app');
    expect(shortPath(folder, 5)).toBe('web-\u2026');
    expect(shortPath('/', 5)).toBe('/');
    for (const columns of [1, 8, 11, 12, 15, 24, 60]) {
      expect(textWidth(stripAnsi(rule({ folder }, columns)))).toBe(columns);
    }
  });

  test('a plain rule without a folder, in a list, in an area and in a sliver of a pane', () => {
    const plain = '\u2500'.repeat(40);
    const folder = '~/projects/my-repo';
    expect(stripAnsi(rule({}))).toBe(plain);
    expect(stripAnsi(rule({ folder, kind: 'list' }))).toBe(plain);
    expect(stripAnsi(rule({ folder, kind: 'area' }))).toBe(plain);
    expect(stripAnsi(rule({ folder, kind: 'folder' }))).toContain(folder);
    expect(stripAnsi(rule({ folder }, 10))).toBe('\u2500'.repeat(10));
  });

  test('runWatch passes it to the screen and to a pipe', async () => {
    for (const tty of [true, false]) {
      const term = fakeTerminal(40, 12, tty);
      const done = runWatch(fakeSource([[todo('1', 'A')]]), {
        intervalMs: 0,
        stdin: term.stdin,
        stdout: term.stdout,
        signals: [],
        folder: '~/projects/my-repo',
      });
      await tick();
      expect(stripAnsi(term.output())).toContain('\u2500\u2500 ~/projects/my-repo \u2500');
      if (tty) term.press('q');
      await done;
    }
  });
});

describe('renderPlain', () => {
  test('header and the whole body, no status line', () => {
    const out = stripAnsi(renderPlain(state({ todos: [todo('1', 'Only one')] }), 40, NOW));
    expect(out.split('\n')).toEqual([
      `\u25B8 Agent${' '.repeat(27)}1 open`,
      '\u2500'.repeat(40),
      ' \u25CB Only one',
    ]);
  });
});

// ── source ──────────────────────────────────────────────────────

describe('createSource', () => {
  test('nothing picked means Today', () => {
    const source = createSource({});
    expect(source.title).toBe('Today');
    expect(source.kind).toBe('list');
  });

  test('project and area keep their names', () => {
    expect(createSource({ project: 'Agent' })).toMatchObject({ title: 'Agent', kind: 'project' });
    expect(createSource({ area: 'Work' })).toMatchObject({ title: 'Work', kind: 'area' });
  });

  test('one thing at a time, and no blank names', () => {
    expect(() => createSource({ project: 'A', list: 'inbox' })).toThrow('one thing');
    expect(() => createSource({ project: '  ' })).toThrow('blank');
  });

  test('a project is looked up by name once, then by its id', async () => {
    const urls: string[] = [];
    const fetchImpl = (async (url: string) => {
      urls.push(url);
      return Response.json({ project: 'Agent / CLI', id: 'P1', todos: [todo('1', 'A')] });
    }) as unknown as typeof fetch;
    const source = createSource({ project: 'Agent / CLI', server: 'http://h:1/', fetchImpl });
    expect(await source.fetch()).toHaveLength(1);
    await source.fetch();
    expect(urls).toEqual([
      'http://h:1/api/projects/Agent%20%2F%20CLI/todos',
      'http://h:1/api/projects/Agent%20%2F%20CLI/todos?id=P1',
    ]);
  });
});

describe('httpReader', () => {
  test('sends the bearer token and hits the list and area routes', async () => {
    const seen: { url: string; auth?: string }[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      seen.push({ url, auth: (init.headers as Record<string, string>).Authorization });
      return Response.json({ todos: [] });
    }) as unknown as typeof fetch;
    const reader = httpReader('http://h:1', ['secret'], fetchImpl);
    await reader.list('inbox');
    await reader.area('Home & Garden');
    expect(seen).toEqual([
      { url: 'http://h:1/api/todos?list=inbox', auth: 'Bearer secret' },
      { url: 'http://h:1/api/areas/Home%20%26%20Garden/todos', auth: 'Bearer secret' },
    ]);
  });

  test('server errors carry the server message, 401 says how to fix it', async () => {
    const answer = (status: number, body: unknown) =>
      (async () => Response.json(body, { status })) as unknown as typeof fetch;
    await expect(
      httpReader('http://h:1', [], answer(404, { ok: false, error: 'Project not found' })).list(
        'today',
      ),
    ).rejects.toThrow('Project not found');
    await expect(
      httpReader('http://h:1', [], answer(401, { ok: false, error: 'Unauthorized' })).list('today'),
    ).rejects.toThrow('AWESOME_THINGS_TOKEN');
  });

  test('a server that is down is named', async () => {
    const down = (async () => {
      throw new Error('ECONNREFUSED');
    }) as unknown as typeof fetch;
    await expect(httpReader('http://h:1', [], down).list('today')).rejects.toThrow(
      'http://h:1 does not answer (ECONNREFUSED)',
    );
    await expect(httpReader('http://h:1', [], down, 'start it').list('today')).rejects.toThrow(
      'http://h:1 does not answer \u2014 start it (ECONNREFUSED)',
    );
  });
});

describe('resolveEndpoint', () => {
  const base = { defaultPort: 32123 };

  test('the local server is the default, with a hint for when it is down', () => {
    expect(resolveEndpoint(base)).toEqual({
      server: 'http://localhost:32123',
      tokens: [],
      downHint: LOCAL_DOWN_HINT,
    });
    expect(resolveEndpoint({ ...base, server: '' }).server).toBe('http://localhost:32123');
  });

  test('port: plist, then config file, then the default', () => {
    const at = (input: object) => resolveEndpoint({ ...base, ...input }).server;
    expect(at({ installed: { port: 4000 }, file: { port: 32121 } })).toBe('http://localhost:4000');
    expect(at({ file: { port: 32121 } })).toBe('http://localhost:32121');
  });

  test('tokens: the daemon first, the shell last — a flag replaces them all', () => {
    const installed = { token: 'plist' };
    const file = { token: 'file' };
    expect(resolveEndpoint({ ...base, installed, file, envToken: 'env' }).tokens).toEqual([
      'plist',
      'file',
      'env',
    ]);
    expect(resolveEndpoint({ ...base, file, envToken: 'file' }).tokens).toEqual(['file']);
    expect(
      resolveEndpoint({ ...base, installed, file, envToken: 'env', token: 'flag' }).tokens,
    ).toEqual(['flag']);
  });

  test('the daemon and file tokens never go to a server URL someone typed', () => {
    const far = { ...base, server: 'https://far.away' };
    expect(
      resolveEndpoint({ ...far, installed: { token: 'plist' }, file: { token: 'f' } }),
    ).toEqual({ server: 'https://far.away', tokens: [] });
    expect(resolveEndpoint({ ...far, envToken: 'env' }).tokens).toEqual(['env']);
  });

  test('AWESOME_THINGS_MCP_URL beats the local server and gets its own token only', () => {
    const input = {
      ...base,
      mcp: { url: 'https://far.away/mcp', token: 'mcp' },
      installed: { port: 4000, token: 'plist' },
      file: { token: 'file' },
      envToken: 'env',
    };
    expect(resolveEndpoint(input)).toEqual({
      server: 'https://far.away',
      tokens: ['mcp'],
      downHint: REMOTE_DOWN_HINT,
    });
    expect(resolveEndpoint({ ...input, token: 'flag' }).tokens).toEqual(['flag']);
    expect(resolveEndpoint({ ...input, mcp: { url: 'https://far.away/mcp' } }).tokens).toEqual([]);
  });

  test('flags beat AWESOME_THINGS_MCP_URL: a typed server, the bare --server, --direct', () => {
    const input = { ...base, mcp: { url: 'https://far.away/mcp', token: 'mcp' }, envToken: 'env' };
    expect(resolveEndpoint({ ...input, server: 'https://typed' })).toEqual({
      server: 'https://typed',
      tokens: ['env'],
    });
    expect(resolveEndpoint({ ...input, server: '' })).toEqual({
      server: 'http://localhost:32123',
      tokens: ['env'],
      downHint: LOCAL_DOWN_HINT,
    });
    expect(resolveEndpoint({ ...input, direct: true })).toEqual({});
  });

  test('an MCP URL gives the server and, in its path form, the token', () => {
    expect(parseMcpUrl('https://h.dev/mcp')).toEqual({ server: 'https://h.dev' });
    expect(parseMcpUrl(' https://h.dev:8443/things/mcp/ ')).toEqual({
      server: 'https://h.dev:8443/things',
    });
    expect(parseMcpUrl('https://h.dev/mcp/auth/s3cret')).toEqual({
      server: 'https://h.dev',
      token: 's3cret',
    });
    expect(parseMcpUrl('https://h.dev')).toEqual({ server: 'https://h.dev' });
    expect(() => parseMcpUrl('h.dev/mcp/auth/s3cret')).toThrow(/^(?!.*s3cret).*not a URL/);
  });

  test('--direct skips the server, and cannot be combined with --server', () => {
    expect(resolveEndpoint({ ...base, direct: true, installed: { token: 'plist' } })).toEqual({});
    expect(() => resolveEndpoint({ ...base, direct: true, server: '' })).toThrow('exclude');
  });
});

describe('httpReader token fallback', () => {
  test('a 401 moves on to the next token, and the one that worked is kept', async () => {
    const sent: Array<string | undefined> = [];
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      const auth = (init.headers as Record<string, string>).Authorization;
      sent.push(auth);
      return auth === 'Bearer good'
        ? Response.json({ todos: [] })
        : Response.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
    }) as unknown as typeof fetch;
    const reader = httpReader('http://h:1', ['stale', 'good', 'never'], fetchImpl);
    await reader.list('today');
    await reader.list('today');
    expect(sent).toEqual(['Bearer stale', 'Bearer good', 'Bearer good']);
  });

  test('when every token is refused the error says so', async () => {
    const refuse = (async () =>
      Response.json(
        { ok: false, error: 'Unauthorized' },
        { status: 401 },
      )) as unknown as typeof fetch;
    await expect(httpReader('http://h:1', ['a', 'b'], refuse).list('today')).rejects.toThrow(
      'Unauthorized',
    );
  });
});

// ── app ─────────────────────────────────────────────────────────

function fakeTerminal(columns = 40, rows = 12, tty = true) {
  let output = '';
  let raw = false;
  const stdin = Object.assign(new EventEmitter(), {
    isTTY: tty,
    setRawMode(value: boolean) {
      raw = value;
      return stdin;
    },
    setEncoding() {},
    resume() {},
    pause() {},
  });
  const stdout = Object.assign(new EventEmitter(), {
    isTTY: tty,
    columns,
    rows,
    write(chunk: string) {
      output += chunk;
      return true;
    },
  });
  return {
    stdin: stdin as unknown as NodeJS.ReadStream,
    stdout: stdout as unknown as NodeJS.WriteStream,
    output: () => output,
    clear: () => {
      output = '';
    },
    isRaw: () => raw,
    press: (keys: string) => stdin.emit('data', keys),
  };
}

function fakeSource(answers: Array<TodoItem[] | Error>): WatchSource & { calls: number } {
  const source = {
    title: 'Agent',
    kind: 'project' as const,
    calls: 0,
    async fetch() {
      const answer = answers[Math.min(source.calls, answers.length - 1)]!;
      source.calls++;
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
  return source;
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

describe('runWatch', () => {
  test('without a terminal it prints one frame and returns', async () => {
    const term = fakeTerminal(40, 12, false);
    const source = fakeSource([
      [todo('1', 'Piped'), todo('2', 'Shipped', { status: 'completed' })],
    ]);
    await runWatch(source, { intervalMs: 5000, stdin: term.stdin, stdout: term.stdout });
    expect(source.calls).toBe(1);
    expect(stripAnsi(term.output())).toContain('\u25CB Piped');
    // Nobody can press `c` in a pipe: completed todos are printed.
    expect(stripAnsi(term.output())).toContain('\u2713 Shipped');
    expect(term.output()).not.toContain('\x1b[?1049h');
  });

  test('draws, refreshes on r, toggles on c and restores the terminal on q', async () => {
    const term = fakeTerminal();
    const source = fakeSource([
      [todo('1', 'First'), todo('2', 'Shipped', { status: 'completed' })],
      [todo('1', 'First'), todo('2', 'Shipped', { status: 'completed' }), todo('3', 'Added')],
    ]);
    const done = runWatch(source, {
      intervalMs: 0,
      stdin: term.stdin,
      stdout: term.stdout,
      signals: [],
    });
    await tick();
    expect(term.isRaw()).toBe(true);
    expect(term.output()).toContain('\x1b[?1049h');
    expect(stripAnsi(term.output())).toContain('First');
    expect(source.calls).toBe(1);

    term.clear();
    term.press('r');
    await tick();
    expect(source.calls).toBe(2);
    expect(stripAnsi(term.output())).toContain('Added');
    // Only changed rows are repainted — the untouched first todo is not written again.
    expect(stripAnsi(term.output())).not.toContain('First');

    term.clear();
    // Completed todos start hidden, `c` brings them back.
    term.press('c');
    expect(stripAnsi(term.output())).toContain('\u2500\u2500 done \u00B7 1 ');
    term.clear();
    term.press('c');
    expect(stripAnsi(term.output())).not.toContain('Shipped');

    term.press('q');
    await done;
    expect(term.isRaw()).toBe(false);
    expect(term.output().endsWith(LEAVE + restoreSequence())).toBe(true);
  });

  test('refreshes on its own and keeps the last list when a fetch fails', async () => {
    const term = fakeTerminal();
    const source = fakeSource([[todo('1', 'Kept')], new Error('Things3 is not running')]);
    const done = runWatch(source, {
      intervalMs: 10,
      stdin: term.stdin,
      stdout: term.stdout,
      signals: [],
    });
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(source.calls).toBeGreaterThanOrEqual(3);
    const screen = stripAnsi(term.output());
    expect(screen).toContain('Kept');
    expect(screen).toContain('\u2717 Things3 is not running');
    term.press('\x03');
    await done;
    const calls = source.calls;
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(source.calls).toBe(calls);
  });

  test('a key pressed during a fetch does not start a second one', async () => {
    const term = fakeTerminal();
    let release: (todos: TodoItem[]) => void = () => {};
    let calls = 0;
    const source: WatchSource = {
      title: 'Slow',
      kind: 'list',
      fetch: () => {
        calls++;
        return new Promise((resolve) => {
          release = resolve;
        });
      },
    };
    const done = runWatch(source, {
      intervalMs: 0,
      stdin: term.stdin,
      stdout: term.stdout,
      signals: [],
    });
    term.press('rrr');
    await tick();
    expect(calls).toBe(1);
    release([todo('1', 'Late answer')]);
    await tick();
    expect(stripAnsi(term.output())).toContain('Late answer');
    term.press('q');
    await done;
  });
});

// ── restart ─────────────────────────────────────────────────────

describe('Ctrl+R', () => {
  test('leaves the view as q does, but asks for a restart', async () => {
    for (const [key, end] of [
      ['\x12', 'restart'],
      ['q', 'quit'],
    ] as const) {
      const term = fakeTerminal();
      const done = runWatch(fakeSource([[todo('1', 'A')]]), {
        intervalMs: 0,
        stdin: term.stdin,
        stdout: term.stdout,
        signals: [],
      });
      await tick();
      term.press(key);
      expect(await done).toBe(end);
      expect(term.isRaw()).toBe(false);
      expect(term.output().endsWith(LEAVE + restoreSequence())).toBe(true);
    }
  });

  const started = {
    argv0: '/opt/homebrew/bin/node',
    execPath: '/opt/homebrew/Cellar/node/26.0.0/bin/node',
    execArgv: ['--no-warnings'],
    argv: ['/opt/homebrew/Cellar/node/26.0.0/bin/node', '/x/lib/cli.js', 'watch', 'My Project'],
  };

  test('runs the same command, by the path of node that survives an upgrade', () => {
    expect(restartCommand(started, () => true)).toEqual({
      file: '/opt/homebrew/bin/node',
      args: ['--no-warnings', '/x/lib/cli.js', 'watch', 'My Project'],
    });
    expect(restartCommand({ ...started, argv0: 'node' }, () => true).file).toBe(started.execPath);
    expect(() => restartCommand(started, () => false)).toThrow('open the pane anew');
  });

  test('forgets what the config file put into the environment', () => {
    expect(
      restartEnv({ HOME: '/me', AWESOME_THINGS_TOKEN: 'old' }, ['AWESOME_THINGS_TOKEN']),
    ).toEqual({ HOME: '/me' });
  });
});

// ── links ───────────────────────────────────────────────────────

const OSC = (url: string) => `\x1b]8;;${url}\x1b\\`;

describe('hyperlink and clip', () => {
  test('an OSC 8 link around the text, control characters dropped from the url', () => {
    expect(hyperlink('https://a.b/c', 'x')).toBe(`${OSC('https://a.b/c')}x${OSC('')}`);
    expect(hyperlink('https://a.b/\x1b]evil\x07', 'x')).toBe(
      `${OSC('https://a.b/]evil')}x${OSC('')}`,
    );
  });

  test('links cost no columns', () => {
    const line = `${hyperlink('things:///show?id=1', 'Buy milk')} rest`;
    expect(clip(line, 13)).toBe(line);
    expect(textWidth(stripEscapes(line))).toBe(13);
  });

  test('a cut inside a link closes it, so it never spans the next rows', () => {
    const out = clip(hyperlink('https://a.b', 'long link text'), 4);
    expect(stripEscapes(out)).toBe('long');
    expect(out.endsWith(`${OSC('')}\x1b[0m`)).toBe(true);
  });

  test('a cut after a closed link does not close it twice', () => {
    const out = clip(`${hyperlink('https://a.b', 'ab')} and more`, 4);
    expect(out).toBe(`${hyperlink('https://a.b', 'ab')} a\x1b[0m`);
  });
});

describe('findUrls', () => {
  test('markdown links, autolinks and bare urls in order, each once', () => {
    expect(
      findUrls(
        'PR: https://github.com/x/y/pull/1. See [docs](https://docs.x.io/a_(b)) and <obsidian://open?vault=V&file=F>, again https://github.com/x/y/pull/1',
      ),
    ).toEqual([
      'https://github.com/x/y/pull/1',
      'https://docs.x.io/a_(b)',
      'obsidian://open?vault=V&file=F',
    ]);
  });

  test('unsafe schemes and plain text give nothing', () => {
    expect(findUrls('[x](javascript:alert(1)) file:///etc/passwd no links here')).toEqual([]);
  });
});

describe('links in the view', () => {
  const linked = (overrides: Partial<WatchState> = {}) => state({ links: true, ...overrides });

  test('icon and name open the todo in Things3', () => {
    const [line] = bodyLines(linked({ todos: [todo('A1', 'Ship it')] }), 40, NOW);
    expect(line).toContain(OSC('things:///show?id=A1'));
    expect(stripEscapes(line!)).toBe(' \u25CB Ship it');
  });

  test('urls from the notes become a clickable meta line', () => {
    const t = todo('1', 'Review', {
      notes:
        'PR https://github.com/isuvorov/awesome-things/pull/7 and [doc](obsidian://open?file=a)',
    });
    const lines = bodyLines(linked({ todos: [t] }), 80, NOW);
    expect(stripEscapes(lines[1]!)).toBe(
      '   \u2197 github.com/isuvorov/awesome-things/pull/7  \u2197 obsidian://open?file=a',
    );
    expect(lines[1]).toContain(OSC('https://github.com/isuvorov/awesome-things/pull/7'));
    expect(lines[1]).toContain(OSC('obsidian://open?file=a'));
  });

  test('no links means no escape sequences of that kind, labels still shown', () => {
    const t = todo('1', 'Review', { notes: 'https://example.com/x' });
    const lines = bodyLines(state({ todos: [t] }), 40, NOW);
    expect(lines.join('')).not.toContain('\x1b]8;');
    expect(stripEscapes(lines[1]!)).toBe('   \u2197 example.com/x');
  });

  test('the header title points at the project', () => {
    const frame = renderFrame(
      linked({ titleUrl: thingsUrl('P1'), todos: [] }),
      { columns: 40, rows: 5 },
      NOW,
    );
    expect(frame.lines[0]).toContain(OSC('things:///show?id=P1'));
  });

  test('urlLabel drops the scheme and www for web pages only', () => {
    expect(urlLabel('https://www.github.com/a/b/')).toBe('github.com/a/b');
    expect(urlLabel('things:///show?id=1')).toBe('things:///show?id=1');
  });

  test('sources know where they live in Things3', async () => {
    expect(createSource({ list: 'inbox' }).thingsUrl?.()).toBe('things:///show?id=inbox');
    expect(createSource({ area: 'AI Space' }).thingsUrl?.()).toBe(
      'things:///show?query=AI%20Space',
    );
    const fetchImpl = (async () =>
      Response.json({ project: 'Agent', id: 'P1', todos: [] })) as unknown as typeof fetch;
    const project = createSource({ project: 'Agent', server: 'http://h:1', fetchImpl });
    expect(project.thingsUrl?.()).toBeUndefined();
    await project.fetch();
    expect(project.thingsUrl?.()).toBe('things:///show?id=P1');
  });

  test('a pipe never gets hyperlinks', async () => {
    const term = fakeTerminal(40, 12, false);
    const source = fakeSource([[todo('1', 'Piped', { notes: 'https://example.com' })]]);
    await runWatch(source, { intervalMs: 5000, stdin: term.stdin, stdout: term.stdout });
    expect(term.output()).not.toContain('\x1b]8;');
  });

  test('a terminal gets them unless --no-links', async () => {
    for (const links of [true, false]) {
      const term = fakeTerminal();
      const done = runWatch(fakeSource([[todo('1', 'Clickable')]]), {
        intervalMs: 0,
        stdin: term.stdin,
        stdout: term.stdout,
        signals: [],
        links,
      });
      await tick();
      expect(term.output().includes(OSC('things:///show?id=1'))).toBe(links);
      term.press('q');
      await done;
    }
  });
});

// ── tab title and Rex status ────────────────────────────────────

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');
const fromB64 = (s: string) => Buffer.from(s, 'base64').toString('utf8');

describe('tab title', () => {
  test('the project, and a call when something waits for you', () => {
    expect(tabTitle('awesome-things', [todo('1', 'A')], NOW)).toBe('\uD83D\uDCCB awesome-things');
    expect(
      tabTitle(
        'awesome-things',
        [
          todo('1', 'A', { tags: 'you' }),
          todo('2', 'B', { tags: 'you' }),
          todo('3', 'C', { tags: 'you', when: '2026-12-30' }),
        ],
        NOW,
      ),
    ).toBe('\u{1F451} awesome-things \u00B7 2 for you: A');
    expect(tabTitle('X', undefined, NOW)).toBe('\uD83D\uDCCB X');
  });

  test('names the first todo that waits today, not one put off or done', () => {
    expect(
      tabTitle(
        'X',
        [
          todo('1', 'Next'),
          todo('2', 'Put off', { tags: 'you', when: '2026-12-30' }),
          todo('3', 'Залить скиллы', { tags: '\u{1F451}' }),
        ],
        NOW,
      ),
    ).toBe('\u{1F451} X \u00B7 1 for you: Залить скиллы');
    const long = tabTitle('X', [todo('1', 'ж'.repeat(300), { tags: 'you' })], NOW);
    expect(long).toBe(`\u{1F451} X \u00B7 1 for you: ${'ж'.repeat(59)}\u2026`);
  });

  test('work in progress leads over what waits for you, which stays named', () => {
    const now = todo('1', 'Work', { tags: 'now' });
    const you = todo('2', 'Pick a logo', { tags: '\u{1F451}' });
    const both = '\u25B6\uFE0F X \u00B7 1 for you: Pick a logo';
    expect(tabTitle('X', [you, now], NOW)).toBe(both);
    expect(tabTitle('X', [now, you], NOW)).toBe(both);
    // A finished step, or a crown on the step itself, is not work in progress.
    const waits = '\u{1F451} X \u00B7 1 for you: Pick a logo';
    expect(tabTitle('X', [you, { ...now, status: 'completed' }], NOW)).toBe(waits);
    expect(tabTitle('X', [{ ...you, tags: 'now, \u{1F451}' }], NOW)).toBe(waits);
  });

  test('says what the plan is up to: working, idle or empty', () => {
    const now = todo('1', 'Work', { tags: 'now' });
    const open = todo('2', 'Next');
    const done = todo('3', 'Done', { status: 'completed' });
    const putOff = todo('4', 'Later', { tags: 'you', when: '2026-12-30' });
    expect(tabTitle('X', [open, now], NOW)).toBe('\u25B6\uFE0F X');
    expect(tabTitle('X', [open, done], NOW)).toBe('\uD83D\uDCCB X');
    expect(tabTitle('X', [done, putOff], NOW)).toBe('\u2705 X');
    expect(tabTitle('X', [], NOW)).toBe('\u2705 X');
    expect(tabTitle('X', [{ ...now, status: 'completed' }], NOW)).toBe('\u2705 X');
  });

  test('OSC 0 with control characters made harmless', () => {
    expect(titleSequence('a\x07b\x1bc')).toBe('\x1b]0;a b c\x07');
  });
});

describe('Rex program status (OSC 7501)', () => {
  test('todos tagged you make the pane blocked with a question', () => {
    const seq = statusSequence(
      'awesome-things',
      [
        todo('1', 'Подписать коммит', { tags: 'you' }),
        todo('2', 'Pick a logo', { tags: 'you' }),
        todo('3', 'Next'),
      ],
      NOW,
    );
    expect(seq).toBe(
      `\x1b]7501;state=blocked:kind=question:app=awesome-things:title=${b64('awesome-things')}:msg=${b64('Подписать коммит (+1 more)')}\x1b\\`,
    );
  });

  test('nothing waiting clears the record', () => {
    const clear = '\x1b]7501;state=clear\x1b\\';
    expect(statusSequence('X', [todo('1', 'A', { tags: 'now' })], NOW)).toBe(clear);
    const putOff = todo('1', 'A', { tags: 'you', when: '2026-12-24' });
    expect(statusSequence('X', [putOff], NOW)).toBe(clear);
  });

  test('a plan with a todo in progress is not blocked', () => {
    const todos = [todo('1', 'Pick a logo', { tags: 'you' }), todo('2', 'Work', { tags: 'now' })];
    expect(statusSequence('X', todos, NOW)).toBe('\x1b]7501;state=clear\x1b\\');
  });

  test('values stay inside the protocol alphabet and limits, never cut mid-character', () => {
    const encoded = base64Utf8('ж'.repeat(200), 192);
    expect(encoded).toMatch(/^[A-Za-z0-9+/=]+$/);
    expect(fromB64(encoded)).toBe('ж'.repeat(96));
    expect(fromB64(base64Utf8('a\nb', 10))).toBe('a b');
  });

  test('restoring clears the status, empties the title and pops the saved one', () => {
    expect(restoreSequence()).toBe(`\x1b]7501;state=clear\x1b\\\x1b]0;\x07${POP_TITLE}`);
  });
});

describe('runWatch and the tab', () => {
  test('a folder without a project is not a finished plan', async () => {
    const term = fakeTerminal();
    const source = { ...fakeSource([[]]), notice: () => 'No project yet' };
    const done = runWatch(source, {
      intervalMs: 0,
      stdin: term.stdin,
      stdout: term.stdout,
      signals: [],
    });
    await tick();
    expect(term.output()).toContain(titleSequence('\uD83D\uDCCB Agent'));
    term.press('q');
    await done;
  });

  test('saves the title, names the tab, calls for you, and puts it all back', async () => {
    const term = fakeTerminal();
    const source = fakeSource([
      [todo('1', 'Work', { tags: 'now' })],
      [todo('1', 'Work', { tags: 'now' }), todo('2', 'Sign it', { tags: 'you' })],
      [todo('1', 'Work', { status: 'completed' }), todo('2', 'Sign it', { tags: 'you' })],
    ]);
    const done = runWatch(source, {
      intervalMs: 0,
      stdin: term.stdin,
      stdout: term.stdout,
      signals: [],
    });
    await tick();
    expect(term.output()).toContain(PUSH_TITLE);
    expect(term.output()).toContain(titleSequence('\u25B6\uFE0F Agent'));
    expect(term.output()).toContain('\x1b]7501;state=clear');

    term.clear();
    term.press('r');
    await tick();
    // Still working: named, not called for.
    expect(term.output()).toContain(titleSequence('\u25B6\uFE0F Agent \u00B7 1 for you: Sign it'));
    expect(term.output()).not.toContain('state=blocked');

    term.clear();
    term.press('r');
    await tick();
    expect(term.output()).toContain(titleSequence('\u{1F451} Agent \u00B7 1 for you: Sign it'));
    expect(term.output()).toContain('state=blocked:kind=question');

    term.clear();
    term.press('r');
    await tick();
    // Same answer, same tab: nothing rewritten.
    expect(term.output()).not.toContain('\x1b]0;');

    term.press('q');
    await done;
    expect(term.output().endsWith(restoreSequence())).toBe(true);
  });

  test('--no-title leaves the tab alone', async () => {
    const term = fakeTerminal();
    const done = runWatch(fakeSource([[todo('1', 'A', { tags: 'you' })]]), {
      intervalMs: 0,
      stdin: term.stdin,
      stdout: term.stdout,
      signals: [],
      title: false,
    });
    await tick();
    term.press('q');
    await done;
    expect(term.output()).not.toContain('\x1b]0;');
    expect(term.output()).not.toContain('7501');
    expect(term.output()).not.toContain(PUSH_TITLE);
  });

  test('a pipe never touches the tab', async () => {
    const term = fakeTerminal(40, 12, false);
    await runWatch(fakeSource([[todo('1', 'A', { tags: 'you' })]]), {
      intervalMs: 5000,
      stdin: term.stdin,
      stdout: term.stdout,
    });
    expect(term.output()).not.toContain('\x1b]0;');
    expect(term.output()).not.toContain('7501');
  });
});

// ── the project of a folder ─────────────────────────────────────

const HOME = '/Users/me';
const project = (overrides: Partial<ProjectItem>): ProjectItem => ({
  id: 'P',
  name: 'x',
  status: 'open',
  notes: '',
  area: AGENT_AREA,
  ...overrides,
});

describe('folder helpers', () => {
  test('gitRoot walks up to the repo, or stays put outside one', () => {
    const repo = new Set(['/Users/me/projects/app/.git']);
    expect(gitRoot('/Users/me/projects/app/src/tui', (p) => repo.has(p))).toBe(
      '/Users/me/projects/app',
    );
    expect(gitRoot('/tmp/scratch', () => false)).toBe('/tmp/scratch');
  });

  test('paths: ~ expanded, trailing slashes dropped, ~ put back for display', () => {
    expect(normalizePath('~/projects/app/', HOME)).toBe('/Users/me/projects/app');
    expect(normalizePath('/', HOME)).toBe('/');
    expect(tildify('/Users/me/projects/app', HOME)).toBe('~/projects/app');
    expect(tildify('/opt/app', HOME)).toBe('/opt/app');
  });

  test('path lines in notes, any case, any number', () => {
    expect(notePaths('Goal: x\nPath: ~/projects/app\n  path:/opt/other/  ', HOME)).toEqual([
      '/Users/me/projects/app',
      '/opt/other',
    ]);
    expect(notePaths('no binding here, repo: https://github.com/x/y', HOME)).toEqual([]);
  });
});

describe('findFolderProjects', () => {
  const dir = '/Users/me/projects/isuvorov-awesome-things';
  const ids = (found: ProjectItem[]) => found.map((p) => p.id);

  test('a path line wins, whatever the name and the area', () => {
    const bound = project({
      id: 'A',
      name: 'awesome-things',
      area: 'Work',
      notes: 'path: ~/projects/isuvorov-awesome-things',
    });
    const named = project({ id: 'B', name: 'isuvorov-awesome-things' });
    expect(ids(findFolderProjects([named, bound], dir, dir, HOME))).toEqual(['A']);
  });

  test('else the repo folder name, but only in the agents area', () => {
    expect(
      ids(
        findFolderProjects([project({ id: 'B', name: 'isuvorov-awesome-things' })], dir, dir, HOME),
      ),
    ).toEqual(['B']);
    expect(
      findFolderProjects(
        [project({ name: 'isuvorov-awesome-things', area: 'Life' })],
        dir,
        dir,
        HOME,
      ),
    ).toEqual([]);
  });

  test('finished projects never count', () => {
    const old = project({ id: 'OLD', status: 'completed', notes: `path: ${dir}` });
    const fresh = project({ id: 'NEW', notes: `path: ${dir}/` });
    expect(ids(findFolderProjects([old, fresh], dir, dir, HOME))).toEqual(['NEW']);
    expect(findFolderProjects([old], dir, dir, HOME)).toEqual([]);
  });

  const lm = '/Users/me/projects/isuvorov-lifemanager';
  const works = [
    project({ id: 'SALE', name: 'Распродажа', notes: `path: ${lm}/projects/sale` }),
    project({
      id: 'GROK',
      name: 'grok-imagine-export',
      notes: 'path: ~/projects/isuvorov-lifemanager',
    }),
    project({ id: 'HEALTH', name: 'Здоровье', notes: 'path: ~/projects/isuvorov-lifemanager' }),
    project({ id: 'AT', name: 'awesome-things', notes: `path: ${dir}` }),
  ];

  test('one folder, many works: the repo root shows every project bound to it or below', () => {
    expect(ids(findFolderProjects(works, lm, lm, HOME))).toEqual(['GROK', 'HEALTH', 'SALE']);
  });

  test('a work folder shows its own project', () => {
    expect(ids(findFolderProjects(works, `${lm}/projects/sale`, lm, HOME))).toEqual(['SALE']);
  });

  test('a folder without its own binding gets the nearest one above, up to the repo root', () => {
    expect(ids(findFolderProjects(works, `${lm}/memories`, lm, HOME))).toEqual(['GROK', 'HEALTH']);
    expect(ids(findFolderProjects(works, `${dir}/src/tui`, dir, HOME))).toEqual(['AT']);
  });

  test('above every repo, everything below shows', () => {
    expect(
      findFolderProjects(works, '/Users/me/projects', '/Users/me/projects', HOME),
    ).toHaveLength(4);
  });

  test('nothing bound, nothing found', () => {
    expect(findFolderProjects([project({ name: 'other' })], dir, dir, HOME)).toEqual([]);
  });

  test('the notice says how an agent binds the folder', () => {
    expect(missingProjectNotice(`${HOME}/projects/app`, HOME)).toContain('path: ~/projects/app');
  });
});

describe('folder source', () => {
  test('waits for the project, then follows it by id', async () => {
    const urls: string[] = [];
    let projects: ProjectItem[] = [];
    const fetchImpl = (async (url: string) => {
      urls.push(url.replace('http://h:1', ''));
      if (url.endsWith('/api/projects')) return Response.json({ projects });
      return Response.json({ project: 'awesome-things', id: 'P1', todos: [todo('1', 'A')] });
    }) as unknown as typeof fetch;
    const dir = '/nowhere/isuvorov-awesome-things';
    const source = createSource({ folder: dir, server: 'http://h:1', fetchImpl });
    expect(source.title).toBe('isuvorov-awesome-things');

    expect(await source.fetch()).toEqual([]);
    expect(source.notice?.()).toContain('No project for /nowhere/isuvorov-awesome-things');
    expect(source.thingsUrl?.()).toBeUndefined();

    projects = [project({ id: 'P1', name: 'awesome-things', notes: `path: ${dir}` })];
    expect(await source.fetch()).toHaveLength(1);
    expect(source.title).toBe('awesome-things');
    expect(source.notice?.()).toBeUndefined();
    expect(source.thingsUrl?.()).toBe('things:///show?id=P1');

    await source.fetch();
    expect(urls).toEqual([
      '/api/projects',
      '/api/projects',
      '/api/projects/awesome-things/todos?id=P1',
      '/api/projects/awesome-things/todos?id=P1',
    ]);
  });

  test('a failed fetch looks the project up again next time', async () => {
    let fail = true;
    const urls: string[] = [];
    const fetchImpl = (async (url: string) => {
      urls.push(url.replace('http://h:1', ''));
      if (url.endsWith('/api/projects'))
        return Response.json({ projects: [project({ id: 'P1', name: 'app' })] });
      if (fail) return Response.json({ ok: false, error: 'Project not found' }, { status: 404 });
      return Response.json({ project: 'app', id: 'P1', todos: [] });
    }) as unknown as typeof fetch;
    const source = createSource({ folder: '/x/app', server: 'http://h:1', fetchImpl });
    await expect(source.fetch()).rejects.toThrow('Project not found');
    fail = false;
    await source.fetch();
    expect(urls.filter((u) => u === '/api/projects')).toHaveLength(2);
  });

  test('the pane shows the notice instead of "no todos"', () => {
    const lines = bodyLines(
      state({ todos: [], notice: missingProjectNotice('/x/app', HOME) }),
      60,
      NOW,
    );
    expect(stripAnsi(lines.join(' '))).toContain('No project for /x/app');
    expect(stripAnsi(lines.join(' '))).not.toContain('no todos');
  });
});

// ── the crown ───────────────────────────────────────────────────

describe('the crown tag', () => {
  test('👑 waits for the owner, with or without a variation selector; you still counts', () => {
    const lines = bodyLines(
      state({
        todos: [
          todo('1', 'Crowned', { tags: '\u{1F451}' }),
          todo('2', 'Old style', { tags: 'you' }),
          todo('3', 'Selector', { tags: '\u{1F451}\uFE0F, git' }),
          todo('4', 'Plain'),
        ],
      }),
      44,
      NOW,
    ).map(stripAnsi);
    expect(lines[0]).toStartWith('\u2500\u2500 waiting for you \u00B7 3 ');
    expect(lines).toContain(' \u265B Crowned');
    expect(lines).toContain(' \u265B Old style');
    expect(lines).toContain('   #git');
    expect(lines.join('\n')).not.toContain('#\u{1F451}');
  });

  test('--tag alone looks through Anytime and keeps only that tag', async () => {
    const urls: string[] = [];
    const fetchImpl = (async (url: string) => {
      urls.push(url.replace('http://h:1', ''));
      return Response.json({
        list: 'Anytime',
        todos: [
          todo('1', 'Pick a logo', { tags: '\u{1F451}', project: 'brand' }),
          todo('2', 'Write code', { tags: 'now', project: 'app' }),
        ],
      });
    }) as unknown as typeof fetch;
    const source = createSource({ tag: '\u{1F451}', server: 'http://h:1', fetchImpl });
    expect(source.title).toBe('#\u{1F451}');
    expect(source.kind).toBe('list');
    expect((await source.fetch()).map((t) => t.id)).toEqual(['1']);
    expect(urls).toEqual(['/api/todos?list=anytime']);
  });

  test('--tag narrows any other source too', async () => {
    const fetchImpl = (async () =>
      Response.json({
        project: 'app',
        id: 'P1',
        todos: [todo('1', 'A', { tags: 'Bug' }), todo('2', 'B')],
      })) as unknown as typeof fetch;
    const source = createSource({ project: 'app', tag: 'bug', server: 'http://h:1', fetchImpl });
    expect(source.title).toBe('app #bug');
    expect((await source.fetch()).map((t) => t.id)).toEqual(['1']);
  });
});

describe('a folder with several works', () => {
  test('one fetch brings every project, the source turns into a folder', async () => {
    const urls: string[] = [];
    const fetchImpl = (async (url: string) => {
      urls.push(url.replace('http://h:1', ''));
      if (url.endsWith('/api/projects')) {
        return Response.json({
          projects: [
            project({ id: 'A', name: 'alpha', notes: 'path: /x/lm' }),
            project({ id: 'B', name: 'beta', notes: 'path: /x/lm/projects/b' }),
          ],
        });
      }
      const id = new URL(url).searchParams.get('id');
      return Response.json({
        project: '',
        id,
        todos: [todo(`${id}1`, `todo of ${id}`, { project: '' })],
      });
    }) as unknown as typeof fetch;
    const source = createSource({
      folder: '/x/lm',
      root: '/x/lm',
      server: 'http://h:1',
      fetchImpl,
    });
    const todos = await source.fetch();
    expect(source.kind).toBe('folder');
    expect(source.title).toBe('lm');
    expect(todos.map((t) => [t.id, t.project])).toEqual([
      ['A1', 'alpha'],
      ['B1', 'beta'],
    ]);
    expect(source.thingsUrl?.()).toBe('things:///show?query=AI%20Space');
    for (let i = 0; i < 5; i++) await source.fetch();
    // The project list is read again every sixth fetch, not every time.
    expect(urls.filter((u) => u === '/api/projects')).toHaveLength(1);
    await source.fetch();
    expect(urls.filter((u) => u === '/api/projects')).toHaveLength(2);
  });

  test('the view groups by project, crowns still on top with their project named', () => {
    const lines = bodyLines(
      state({
        kind: 'folder',
        todos: [
          todo('1', 'Post the stool', { project: 'Распродажа' }),
          todo('2', 'Pick a price', { project: 'Распродажа', tags: '\u{1F451}' }),
          todo('3', 'Export likes', { project: 'grok', tags: 'now' }),
          todo('4', 'Export prompts', { project: 'grok' }),
        ],
      }),
      44,
      NOW,
    ).map(stripAnsi);
    expect(lines[0]).toStartWith('\u2500\u2500 waiting for you \u00B7 1 ');
    expect(lines[1]).toBe(' \u265B Pick a price');
    expect(lines[2]).toBe('   Распродажа');
    expect(lines[4]).toStartWith('\u2500\u2500 Распродажа \u00B7 1 ');
    expect(lines[5]).toBe(' \u25CB Post the stool');
    expect(lines[7]).toStartWith('\u2500\u2500 grok \u00B7 2 ');
    expect(lines[8]).toBe(' \u25B6 Export likes');
    expect(lines[9]).toBe(' \u25CB Export prompts');
  });
});
