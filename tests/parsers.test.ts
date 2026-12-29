import { describe, expect, test } from 'bun:test';
import {
  FIELD_SEPARATOR,
  filterTodosByStatus,
  parseProjectLines,
  parseSearchLines,
  parseSimpleList,
  parseTodoColumns,
  parseTodoDetails,
  parseTodoLines,
} from '../src/tools/parsers.js';

describe('parseTodoLines', () => {
  test('returns empty array for empty string', () => {
    expect(parseTodoLines('')).toEqual([]);
  });

  test('returns empty array for whitespace', () => {
    expect(parseTodoLines('  ')).toEqual([]);
  });

  test('parses single todo', () => {
    const result = parseTodoLines('id1\tBuy milk\topen\tgrocery note\t2024-01-01\tshopping');
    expect(result).toEqual([
      {
        id: 'id1',
        name: 'Buy milk',
        status: 'open',
        notes: 'grocery note',
        dueDate: '2024-01-01',
        tags: 'shopping',
        project: '',
        when: '',
      },
    ]);
  });

  test('parses multiple todos', () => {
    const result = parseTodoLines(
      'id1\tBuy milk\topen\tnote1\t2024-01-01\ttag1\nid2\tTask 2\tcompleted\t\t\ttag2',
    );
    expect(result).toHaveLength(2);
    expect(result[0].id).toBe('id1');
    expect(result[0].name).toBe('Buy milk');
    expect(result[1].id).toBe('id2');
    expect(result[1].name).toBe('Task 2');
    expect(result[1].status).toBe('completed');
  });

  test('handles missing fields gracefully', () => {
    const result = parseTodoLines('id1\tBuy milk\topen');
    expect(result[0]).toEqual({
      id: 'id1',
      name: 'Buy milk',
      status: 'open',
      notes: '',
      dueDate: '',
      tags: '',
      project: '',
      when: '',
    });
  });
});

describe('completion time', () => {
  // AppleScript prints this Mac's local time; the todo carries an instant.
  const at = new Date(2026, 11, 29, 9, 25).toISOString();

  test('both formats turn it into an instant, an open todo has none', () => {
    const line = (name: string, closed: string) =>
      ['id', name, 'completed', '', '', '', '', '', closed].join('\t');
    const [done, open] = parseTodoLines(`${line('A', '2026-12-29 09:25')}\n${line('B', '')}`);
    expect(done!.completedAt).toBe(at);
    expect(open).not.toHaveProperty('completedAt');

    const [a, b] = parseTodoColumns(
      '1\t2\nA\tB\nopen\tcompleted\n\t\n\t\n\t\n\t\n\t\n\t2026-12-29 09:25',
    );
    expect(a).not.toHaveProperty('completedAt');
    expect(b!.completedAt).toBe(at);
  });
});

describe('parseTodoColumns', () => {
  test('the eighth line is the When day', () => {
    const [a, b] = parseTodoColumns('1\t2\nA\tB\nopen\topen\n\t\n\t\n\t\n\t\n\t2026-12-30');
    expect(a!.when).toBe('');
    expect(b!.when).toBe('2026-12-30');
  });

  test('returns empty array for empty string', () => {
    expect(parseTodoColumns('')).toEqual([]);
  });

  test('returns empty array for whitespace', () => {
    expect(parseTodoColumns('  ')).toEqual([]);
  });

  test('pads missing lines when trailing empty lines are trimmed', () => {
    expect(parseTodoColumns('a\nb\nc')).toEqual([
      { id: 'a', name: 'b', status: 'c', notes: '', dueDate: '', tags: '', project: '', when: '' },
    ]);
  });

  test('parses single todo', () => {
    const input = 'id1\nBuy milk\nopen\ngrocery note\n2024-01-01\nshopping\nMyProj';
    const result = parseTodoColumns(input);
    expect(result).toEqual([
      {
        id: 'id1',
        name: 'Buy milk',
        status: 'open',
        notes: 'grocery note',
        dueDate: '2024-01-01',
        tags: 'shopping',
        project: 'MyProj',
        when: '',
      },
    ]);
  });

  test('parses multiple todos', () => {
    const input =
      'id1\tid2\nBuy milk\tTask 2\nopen\tcompleted\nnote1\t\n2024-01-01\t\ntag1\ttag2\nProj1\t';
    const result = parseTodoColumns(input);
    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({
      id: 'id1',
      name: 'Buy milk',
      status: 'open',
      notes: 'note1',
      dueDate: '2024-01-01',
      tags: 'tag1',
      project: 'Proj1',
      when: '',
    });
    expect(result[1]).toEqual({
      id: 'id2',
      name: 'Task 2',
      status: 'completed',
      notes: '',
      dueDate: '',
      tags: 'tag2',
      project: '',
      when: '',
    });
  });

  test('handles missing fields gracefully', () => {
    const input = 'id1\tid2\nBuy milk\tTask 2\nopen\tcompleted\n\t\n\t\n\t\n\t';
    const result = parseTodoColumns(input);
    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({
      id: 'id1',
      name: 'Buy milk',
      status: 'open',
      notes: '',
      dueDate: '',
      tags: '',
      project: '',
      when: '',
    });
  });

  test('decodes URL-encoded notes', () => {
    const input = 'id1\nTest\nopen\nHello%20World%2C%20test\n\n\n';
    const result = parseTodoColumns(input);
    expect(result[0].notes).toBe('Hello World, test');
  });

  test('decodes %0A-encoded newlines in notes', () => {
    const input = 'id1\nTask\nopen\nLine1%0ALine2%0ALine3\n2024-01-01\ntag1\nMyProj';
    const result = parseTodoColumns(input);
    expect(result[0].notes).toBe('Line1\nLine2\nLine3');
    expect(result[0].dueDate).toBe('2024-01-01');
    expect(result[0].tags).toBe('tag1');
    expect(result[0].project).toBe('MyProj');
  });
});

describe('parseProjectLines', () => {
  test('returns empty array for empty string', () => {
    expect(parseProjectLines('', false)).toEqual([]);
  });

  test('parses projects without area', () => {
    const result = parseProjectLines('pid1\tMy Project\topen\tsome notes', false);
    expect(result).toEqual([
      { id: 'pid1', name: 'My Project', status: 'open', notes: 'some notes' },
    ]);
  });

  test('parses projects with area', () => {
    const result = parseProjectLines('pid1\tMy Project\topen\tnotes\tWork', true);
    expect(result).toEqual([
      { id: 'pid1', name: 'My Project', status: 'open', notes: 'notes', area: 'Work', tags: '' },
    ]);
  });

  test('parses project tags after the area', () => {
    const result = parseProjectLines('pid1\tMy Project\topen\tnotes\tWork\t🎯, ai', true);
    expect(result[0]!.tags).toBe('🎯, ai');
    expect(result[0]!.area).toBe('Work');
  });

  test('parses projects with empty area', () => {
    const result = parseProjectLines('pid1\tMy Project\topen\tnotes\t', true);
    expect(result).toEqual([
      { id: 'pid1', name: 'My Project', status: 'open', notes: 'notes', area: '', tags: '' },
    ]);
  });
});

describe('parseSearchLines', () => {
  test('returns empty array for empty string', () => {
    expect(parseSearchLines('')).toEqual([]);
  });

  test('parses single search result', () => {
    const result = parseSearchLines(
      'id1\tToday\tBuy milk\topen\tgrocery note\t2024-01-01\tshopping\tMyProj\tWork',
    );
    expect(result).toEqual([
      {
        id: 'id1',
        list: 'Today',
        name: 'Buy milk',
        status: 'open',
        notes: 'grocery note',
        dueDate: '2024-01-01',
        tags: 'shopping',
        project: 'MyProj',
        area: 'Work',
      },
    ]);
  });

  test('parses multiple search results', () => {
    const result = parseSearchLines(
      'id1\tToday\tBuy milk\topen\tnote1\t\ttag1\t\nid2\tInbox\tBuy bread\topen\t\t\t\t',
    );
    expect(result).toHaveLength(2);
    expect(result[0].id).toBe('id1');
    expect(result[0].list).toBe('Today');
    expect(result[0].notes).toBe('note1');
    expect(result[1].id).toBe('id2');
    expect(result[1].list).toBe('Inbox');
    expect(result[1].notes).toBe('');
  });

  test('handles missing fields', () => {
    const result = parseSearchLines('id1\tInbox\tTest');
    expect(result).toEqual([
      {
        id: 'id1',
        list: 'Inbox',
        name: 'Test',
        status: '',
        notes: '',
        dueDate: '',
        tags: '',
        project: '',
        area: '',
      },
    ]);
  });

  test('decodes URL-encoded notes', () => {
    const result = parseSearchLines('id1\tInbox\tTest\topen\tHello%20World%2C%20test\t\t\t');
    expect(result[0].notes).toBe('Hello World, test');
  });

  test('deduplicates todos with same name across lists', () => {
    const result = parseSearchLines(
      'id1\tAnytime\tTEST-AREA\topen\t\t\t\t\nid2\tUpcoming\tTEST-AREA\topen\t\t\t\t',
    );
    expect(result).toHaveLength(1);
    expect(result[0].list).toBe('Anytime');
    expect(result[0].name).toBe('TEST-AREA');
  });
});

describe('parseSimpleList', () => {
  test('returns empty array for empty string', () => {
    expect(parseSimpleList('')).toEqual([]);
  });

  test('parses comma-separated list', () => {
    expect(parseSimpleList('work, personal, shopping')).toEqual(['work', 'personal', 'shopping']);
  });

  test('parses single item', () => {
    expect(parseSimpleList('work')).toEqual(['work']);
  });
});

describe('filterTodosByStatus', () => {
  const todos = [
    { id: 'id1', name: 'A', status: 'open', notes: '', dueDate: '', tags: '', project: '' },
    { id: 'id2', name: 'B', status: 'completed', notes: '', dueDate: '', tags: '', project: '' },
    { id: 'id3', name: 'C', status: 'open', notes: '', dueDate: '', tags: '', project: '' },
  ];

  test('returns all when status is undefined', () => {
    expect(filterTodosByStatus(todos, undefined)).toEqual(todos);
  });

  test('returns all when status is "all"', () => {
    expect(filterTodosByStatus(todos, 'all')).toEqual(todos);
  });

  test('filters open todos', () => {
    const result = filterTodosByStatus(todos, 'open');
    expect(result).toHaveLength(2);
    expect(result.every((t) => t.status === 'open')).toBe(true);
  });

  test('filters completed todos', () => {
    const result = filterTodosByStatus(todos, 'completed');
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('B');
  });
});

describe('parseTodoDetails', () => {
  const line = (...fields: string[]) => fields.join(FIELD_SEPARATOR);

  test('returns null for empty output — the todo does not exist', () => {
    expect(parseTodoDetails('')).toBeNull();
    expect(parseTodoDetails('  \n')).toBeNull();
  });

  test('maps every field in script order', () => {
    const todo = parseTodoDetails(
      line(
        'id1',
        'Buy milk',
        'open',
        'note',
        '2026-10-30',
        '2026-10-25',
        'shopping, errands',
        'Home',
        'Life',
        '2026-10-01 09:05',
        '2026-10-02 10:00',
        '',
      ),
    );
    expect(todo).toEqual({
      id: 'id1',
      name: 'Buy milk',
      status: 'open',
      notes: 'note',
      dueDate: '2026-10-30',
      when: '2026-10-25',
      tags: 'shopping, errands',
      project: 'Home',
      area: 'Life',
      created: '2026-10-01 09:05',
      modified: '2026-10-02 10:00',
      completed: '',
    });
  });

  test('keeps tabs and newlines in notes, normalising CR line breaks', () => {
    const todo = parseTodoDetails(line('id1', 'X', 'open', 'a\tb\rc\r\nd\ne'));
    expect(todo?.notes).toBe('a\tb\nc\nd\ne');
  });

  test('fills missing trailing fields with empty strings', () => {
    const todo = parseTodoDetails(line('id1', 'X'));
    expect(todo?.area).toBe('');
    expect(todo?.completed).toBe('');
  });
});
