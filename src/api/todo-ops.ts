import {
  FIELD_SEPARATOR,
  filterTodosByStatus,
  parseSearchLines,
  parseTodoColumns,
  parseTodoDetails,
} from '../tools/parsers.js';
import type {
  ActionResult,
  CancelTodoArgs,
  CompleteTodoArgs,
  CreateTodoArgs,
  DeleteTodoArgs,
  GetTodoArgs,
  GetTodoResult,
  ListTodosArgs,
  ListTodosResult,
  SearchTodosArgs,
  SearchTodosResult,
  UpdateTodoArgs,
} from '../types.js';
import {
  buildDateVar,
  buildProperties,
  capitalize,
  execute,
  quoteString,
  tellThings,
  todoLabel,
  todoRef,
} from '../utils/applescript.js';
import { cloudOps } from './backend.js';
import { runBatch } from './batch.js';
import { NotFoundError } from './errors.js';
import { applyChecklist } from './url-scheme.js';
import { applyWhen } from './when.js';

/**
 * Things3 refuses `set due date to missing value` with -1700 ("Can't make missing
 * value into type date"), so fall back to deleting the property outright.
 */
function clearDueDate(ref: string): string {
  return [
    'try',
    `  set due date of ${ref} to missing value`,
    'on error',
    `  delete due date of ${ref}`,
    'end try',
  ].join('\n');
}

export async function createTodo(args: CreateTodoArgs): Promise<ActionResult> {
  const cloud = await cloudOps();
  if (cloud) return cloud.createTodo(args);
  const props: [string, string][] = [['name', quoteString(args.name)]];

  if (args.notes) {
    props.push(['notes', quoteString(args.notes)]);
  }

  const preamble: string[] = [];

  if (args.due_date) {
    preamble.push(buildDateVar(args.due_date, 'dueD'));
    props.push(['due date', 'dueD']);
  }

  if (args.tags && args.tags.length > 0) {
    props.push(['tag names', quoteString(args.tags.join(', '))]);
  }

  const propertiesStr = buildProperties(props);

  // `make new to do at beginning of project "X"` reports success but silently
  // leaves the todo in the Inbox. Create it, then attach it with the same
  // `set project of` that moveTodoToProject uses — that one actually works.
  // `evening` is not a real container — it is set afterwards, like any other "When".
  const containerList = args.list && args.list !== 'evening' ? capitalize(args.list) : 'Inbox';
  const listName = args.project ? 'Inbox' : containerList;
  const lines = [
    ...preamble,
    `set newTodo to make new to do in list ${quoteString(listName)} with properties ${propertiesStr}`,
  ];
  if (args.project) {
    lines.push(`set project of newTodo to project ${quoteString(args.project)}`);
  }
  lines.push('return id of newTodo');

  const todoId = await execute(tellThings(lines.join('\n')));

  if (args.area && !args.project) {
    const areaCommand = `set area of to do named ${quoteString(args.name)} to area ${quoteString(args.area)}`;
    await execute(tellThings(areaCommand));
  }

  // `move ... to list` pulls a todo OUT of its project, so for a todo that lives
  // in a project the list is expressed as a schedule instead:
  //   today    → scheduled for today, stays in the project
  //   anytime  → an unscheduled project todo already shows up in Anytime
  //   someday  → the only list move that keeps the project
  if (args.project && args.list && args.list !== 'anytime') {
    const ref = `to do id ${quoteString(todoId)}`;
    const command =
      args.list === 'today'
        ? `schedule ${ref} for (current date)`
        : `move ${ref} to list ${quoteString(capitalize(args.list))}`;
    await execute(tellThings(command));
  }

  if (args.list === 'evening' && !args.project) {
    await applyWhen(`to do id ${quoteString(todoId)}`, todoId, 'evening');
  }

  if (args.when) {
    await applyWhen(`to do id ${quoteString(todoId)}`, todoId, args.when);
  }

  if (args.checklist && args.checklist.length > 0) {
    await applyChecklist(`to do id ${quoteString(todoId)}`, todoId, args.checklist);
  }

  const suffix = args.project
    ? ` in project "${args.project}"`
    : args.area
      ? ` in area "${args.area}"`
      : '';
  return { message: `Created todo: ${args.name}${suffix}`, id: todoId };
}

export async function listTodos(args: ListTodosArgs): Promise<ListTodosResult> {
  const cloud = await cloudOps();
  if (cloud) return cloud.listTodos(args);
  const listName = capitalize(args.list);

  // Every property is fetched in one bulk call against a bound list reference.
  // Re-inlining `every to do of list "X"` inside the loop made it O(n) full-list
  // scans — that is what turned a 40-item list into a 4-second call.
  const listRef = `every to do of theList`;
  const script = tellThings(`
set theList to list ${quoteString(listName)}
set todoCount to count of ${listRef}
if todoCount is 0 then return ""
set allIds to id of ${listRef}
set allNames to name of ${listRef}
set allStatuses to status of ${listRef}
set allNotes to notes of ${listRef}
set allDueDates to due date of ${listRef}
set allTags to tag names of ${listRef}
set allProjects to {}
try
  set allProjects to project of ${listRef}
end try
set safeDates to {}
set safeNotes to {}
set safeProjects to {}
set safeTags to {}
repeat with i from 1 to todoCount
  set dd to item i of allDueDates
  if dd is missing value then
    set end of safeDates to ""
  else
    set y to year of dd as string
    set m to month of dd as integer
    if m < 10 then set m to "0" & m
    set d to day of dd
    if d < 10 then set d to "0" & d
    set end of safeDates to y & "-" & m & "-" & d
  end if
  set nn to item i of allNotes
  set AppleScript's text item delimiters to return
  set np to text items of nn
  set AppleScript's text item delimiters to "%0A"
  set nn to np as string
  set AppleScript's text item delimiters to linefeed
  set np to text items of nn
  set AppleScript's text item delimiters to "%0A"
  set nn to np as string
  set AppleScript's text item delimiters to tab
  set np to text items of nn
  set AppleScript's text item delimiters to " "
  set end of safeNotes to np as string
  set tt to item i of allTags
  set AppleScript's text item delimiters to tab
  set tp to text items of tt
  set AppleScript's text item delimiters to " "
  set end of safeTags to tp as string
  set projName to ""
  if i is less than or equal to (count of allProjects) then
    set p to item i of allProjects
    if p is not missing value then
      try
        set projName to name of p
      end try
    end if
  end if
  set end of safeProjects to projName
end repeat
set tid to AppleScript's text item delimiters
set AppleScript's text item delimiters to "\t"
set idLine to allIds as string
set nameLine to allNames as string
set statusLine to allStatuses as string
set noteLine to safeNotes as string
set dateLine to safeDates as string
set tagLine to safeTags as string
set projLine to safeProjects as string
set AppleScript's text item delimiters to tid
return idLine & "\n" & nameLine & "\n" & statusLine & "\n" & noteLine & "\n" & dateLine & "\n" & tagLine & "\n" & projLine`);

  const output = await execute(script, { read: true });
  const todos = parseTodoColumns(output);
  const filtered = filterTodosByStatus(todos, args.status);
  return { list: listName, todos: filtered };
}

/**
 * AppleScript handlers cannot live inside a `tell` block, so this one is prepended to
 * the script. Dates come out as YYYY-MM-DD (plus HH:MM), never the locale's date string.
 */
const FORMAT_DATE_HANDLER = `on fmtDate(d, withTime)
  if d is missing value then return ""
  set y to year of d as string
  set m to month of d as integer
  if m < 10 then set m to "0" & m
  set dd to day of d
  if dd < 10 then set dd to "0" & dd
  set out to y & "-" & m & "-" & dd
  if withTime then
    set hh to (time of d) div 3600
    if hh < 10 then set hh to "0" & hh
    set mm to ((time of d) mod 3600) div 60
    if mm < 10 then set mm to "0" & mm
    set out to out & " " & hh & ":" & mm
  end if
  return out
end fmtDate`;

/** One todo by id, with every field AppleScript exposes — the web page and get_todo use it. */
export async function getTodo(args: GetTodoArgs): Promise<GetTodoResult> {
  const cloud = await cloudOps();
  if (cloud) return cloud.getTodo(args);
  const script = `${FORMAT_DATE_HANDLER}
${tellThings(`
try
  set t to to do id ${quoteString(args.id)}
  set todoName to name of t
on error number -1728
  return ""
end try
set todoId to id of t
set todoStatus to status of t as string
set todoNotes to notes of t
set dueStr to my fmtDate(due date of t, false)
set whenStr to my fmtDate(activation date of t, false)
set createdStr to my fmtDate(creation date of t, true)
set modifiedStr to my fmtDate(modification date of t, true)
set completedStr to my fmtDate(completion date of t, true)
set todoTags to tag names of t
set projName to ""
try
  set projName to name of project of t
end try
set areaName to ""
try
  set areaName to name of area of t
end try
if areaName is "" and projName is not "" then
  try
    set areaName to name of area of project of t
  end try
end if
set sep to character id ${FIELD_SEPARATOR.charCodeAt(0)}
return todoId & sep & todoName & sep & todoStatus & sep & todoNotes & sep & dueStr & sep & whenStr & sep & todoTags & sep & projName & sep & areaName & sep & createdStr & sep & modifiedStr & sep & completedStr`)}`;

  const todo = parseTodoDetails(await execute(script, { read: true }));
  if (!todo) throw new NotFoundError(`Todo not found: ${args.id}`);
  return { todo };
}

export async function completeTodo(args: CompleteTodoArgs): Promise<ActionResult> {
  const cloud = await cloudOps();
  if (cloud) return cloud.completeTodo(args);
  if (args.ids?.length) return runBatch(args.ids, args, completeTodo, 'Completed');

  const ref = todoRef(args);
  const command = `set status of ${ref} to completed\nreturn id of ${ref}`;
  const script = tellThings(command);

  const todoId = await execute(script);
  return { message: `Completed todo: ${todoLabel(args)}`, id: todoId };
}

/**
 * Things3 has three statuses, not two. Cancelling keeps the todo in the Logbook
 * but marks it as "not going to happen" — completing it would claim work that
 * never happened, and deleting it would lose the record.
 */
export async function cancelTodo(args: CancelTodoArgs): Promise<ActionResult> {
  const cloud = await cloudOps();
  if (cloud) return cloud.cancelTodo(args);
  if (args.ids?.length) return runBatch(args.ids, args, cancelTodo, 'Cancelled');

  const ref = todoRef(args);
  // Things3 spells the enumerator `canceled`; the British spelling is tried as a
  // fallback because an unknown enumerator compiles into a plain variable and only
  // blows up at runtime — which the `on error` branch then catches.
  const command = [
    `set theTodo to ${ref}`,
    'try',
    '  set status of theTodo to canceled',
    'on error',
    '  set status of theTodo to cancelled',
    'end try',
    'return id of theTodo',
  ].join('\n');

  const todoId = await execute(tellThings(command));
  return { message: `Cancelled todo: ${todoLabel(args)}`, id: todoId };
}

/**
 * Real deletion, as opposed to `completeTodo`: a todo created by mistake belongs
 * in the Trash, not in the Logbook next to the work that was actually done.
 *
 * Things3 expresses it as a move to the Trash list; the id is read *before* the
 * move, because afterwards the reference no longer resolves. `delete` is kept as
 * a fallback — older Things3 builds accept it where the Trash list move fails.
 */
export async function deleteTodo(args: DeleteTodoArgs): Promise<ActionResult> {
  const cloud = await cloudOps();
  if (cloud) return cloud.deleteTodo(args);
  if (args.ids?.length) return runBatch(args.ids, args, deleteTodo, 'Deleted');

  const ref = todoRef(args);
  const command = [
    `set theTodo to ${ref}`,
    'set theId to id of theTodo',
    'try',
    '  move theTodo to list "Trash"',
    'on error',
    '  delete theTodo',
    'end try',
    'return theId',
  ].join('\n');

  const todoId = await execute(tellThings(command));
  return { message: `Deleted todo ${todoLabel(args)} (moved to Trash)`, id: todoId };
}

export async function updateTodo(args: UpdateTodoArgs): Promise<ActionResult> {
  const cloud = await cloudOps();
  if (cloud) return cloud.updateTodo(args);
  if (args.ids?.length) return runBatch(args.ids, args, updateTodo, 'Updated');

  const commands: string[] = [];
  const ref = todoRef(args);
  const label = todoLabel(args);

  if (args.new_name) {
    commands.push(`set name of ${ref} to ${quoteString(args.new_name)}`);
  }

  if (args.new_notes !== undefined) {
    commands.push(`set notes of ${ref} to ${quoteString(args.new_notes)}`);
  }

  if (args.new_due_date !== undefined) {
    if (args.new_due_date === 'none') {
      commands.push(clearDueDate(ref));
    } else {
      commands.push(buildDateVar(args.new_due_date, 'dueD'));
      commands.push(`set due date of ${ref} to dueD`);
    }
  }

  if (args.new_tags) {
    commands.push(`set tag names of ${ref} to ${quoteString(args.new_tags.join(', '))}`);
  }

  if (commands.length === 0 && args.new_when === undefined && args.new_checklist === undefined) {
    return { message: `No updates specified for todo: ${label}` };
  }

  let todoId = args.id;
  if (commands.length > 0) {
    commands.push(`return id of ${ref}`);
    todoId = await execute(tellThings(commands.join('\n')));
  }

  if (args.new_when !== undefined) {
    await applyWhen(ref, todoId, args.new_when);
    todoId = todoId || (await execute(tellThings(`return id of ${ref}`)));
  }

  if (args.new_checklist !== undefined) {
    await applyChecklist(ref, todoId, args.new_checklist);
    todoId = todoId || (await execute(tellThings(`return id of ${ref}`)));
  }

  return { message: `Updated todo: ${label}`, id: todoId };
}

export async function searchTodos(args: SearchTodosArgs): Promise<SearchTodosResult> {
  const cloud = await cloudOps();
  if (cloud) return cloud.searchTodos(args);
  // A blank query matches every todo, and the per-todo loop below then outlives any timeout.
  if (!args.query.trim()) throw new Error('Search query must not be blank');
  const script = tellThings(`
set allTodos to {}
set searchQuery to ${quoteString(args.query)}
repeat with listName in {"Inbox", "Today", "Anytime", "Upcoming", "Someday"}
  try
    set currentList to contents of listName
    set matches to every to do of list currentList whose name contains searchQuery
    repeat with t in matches
      set todoId to id of t
      set todoName to name of t
      set todoStatus to status of t as string
      set nn to notes of t
      set AppleScript's text item delimiters to return
      set np to text items of nn
      set AppleScript's text item delimiters to "%0A"
      set nn to np as string
      set AppleScript's text item delimiters to linefeed
      set np to text items of nn
      set AppleScript's text item delimiters to "%0A"
      set nn to np as string
      set AppleScript's text item delimiters to tab
      set np to text items of nn
      set AppleScript's text item delimiters to " "
      set nn to np as string
      set dd to due date of t
      if dd is missing value then
        set ddStr to ""
      else
        set y to year of dd as string
        set m to month of dd as integer
        if m < 10 then set m to "0" & m
        set d to day of dd
        if d < 10 then set d to "0" & d
        set ddStr to y & "-" & m & "-" & d
      end if
      set tt to tag names of t
      set AppleScript's text item delimiters to tab
      set tp to text items of tt
      set AppleScript's text item delimiters to " "
      set tt to tp as string
      set projName to ""
      try
        set projName to name of project of t
      end try
      set areaName to ""
      try
        set areaName to name of area of t
      end try
      set end of allTodos to todoId & "\t" & currentList & "\t" & todoName & "\t" & todoStatus & "\t" & nn & "\t" & ddStr & "\t" & tt & "\t" & projName & "\t" & areaName
    end repeat
  end try
end repeat
if (count of allTodos) is 0 then
  return ""
else
  set tid to AppleScript's text item delimiters
  set AppleScript's text item delimiters to linefeed
  set outputStr to allTodos as string
  set AppleScript's text item delimiters to tid
  return outputStr
end if`);

  const output = await execute(script, { read: true });
  const results = parseSearchLines(output);
  return { query: args.query, results };
}
