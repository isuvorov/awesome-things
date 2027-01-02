import { z } from 'zod';

/**
 * Enum that accepts any casing — clients routinely send "Today" or "OPEN".
 * `z.preprocess` keeps the enum visible in the generated JSON Schema.
 */
function lowerEnum<const T extends readonly [string, ...string[]]>(values: T) {
  return z.preprocess(
    (value) => (typeof value === 'string' ? value.toLowerCase() : value),
    z.enum(values),
  );
}

// ── Result Types ────────────────────────────────────────────────

export interface TodoItem {
  id: string;
  name: string;
  status: string;
  notes: string;
  dueDate: string;
  tags: string;
  project: string;
  /**
   * Things' "When" (activation date), YYYY-MM-DD, '' when undated — not the deadline. A day in
   * the future means the todo is put off until then. Missing only when an older server answers.
   */
  when?: string;
  /**
   * Open and put off without a day: in Someday. `when` is '' then, as for Anytime — only this
   * tells them apart. Set when true. AppleScript does not show it for a todo inside a project or
   * an area; Things Cloud always does.
   */
  someday?: true;
  /** Open and in This Evening of the day in `when`. Set when true, Things Cloud only. */
  evening?: true;
  /**
   * When it was ticked off or cancelled, ISO 8601 in UTC — an instant, because the server's clock
   * can sit in another time zone. Only on closed todos; missing when an older server answers.
   */
  completedAt?: string;
}

export interface SearchResultItem {
  id: string;
  list: string;
  name: string;
  status: string;
  notes: string;
  dueDate: string;
  tags: string;
  project: string;
  area: string;
}

/** One entry of a batch run — a failed id must not hide the ones that worked. */
export interface BatchItemResult {
  id: string;
  ok: boolean;
  message: string;
}

export interface ActionResult {
  message: string;
  id?: string;
  /** Ids touched successfully — set by batch calls and by create_project with todos. */
  ids?: string[];
  /** Per-id outcome, only present when the call was a batch. */
  results?: BatchItemResult[];
}

/** One todo with everything AppleScript knows about it — what `get_todo` and `/todo/{id}` show. */
export interface TodoDetails extends TodoItem {
  when: string;
  area: string;
  /** YYYY-MM-DD HH:MM, local time of the Mac. */
  created: string;
  modified: string;
  completed: string;
}

export interface GetTodoResult {
  todo: TodoDetails;
}

export interface ListTodosResult {
  list: string;
  todos: TodoItem[];
}

export interface SearchTodosResult {
  query: string;
  results: SearchResultItem[];
}

export interface ProjectItem {
  id: string;
  name: string;
  status: string;
  notes: string;
  area?: string;
  /** Comma-joined, as Things3 returns `tag names` — same shape as TodoItem.tags. */
  tags?: string;
}

export interface ListProjectsResult {
  area?: string;
  projects: ProjectItem[];
}

export interface GetProjectTodosResult {
  project: string;
  id?: string;
  todos: TodoItem[];
}

export interface GetAreaTodosResult {
  area: string;
  todos: TodoItem[];
}

export interface ListTagsResult {
  tags: string[];
}

export interface ListAreasResult {
  areas: string[];
}

// ── Todo Types ──────────────────────────────────────────────────

export const CreateTodoArgsSchema = z.object({
  name: z.string().describe('Name of the todo'),
  notes: z.string().optional().describe('Additional notes for the todo'),
  due_date: z.string().optional().describe('Due date in YYYY-MM-DD format'),
  tags: z.array(z.string()).optional().describe('List of tag names to apply'),
  list: lowerEnum(['inbox', 'today', 'evening', 'anytime', 'someday'])
    .optional()
    .describe('Target list (defaults to inbox). With project: also moves todo to this list'),
  when: z
    .string()
    .optional()
    .describe(
      'When the todo shows up: YYYY-MM-DD, or today/tomorrow/evening/anytime/someday. ' +
        'Add a time for a phone notification: 2026-09-12@11:00 or today@14:00. ' +
        'This is Things\u2019 "When", not the deadline — use due_date for that',
    ),
  project: z.string().optional().describe('Project name to create the todo in'),
  area: z.string().optional().describe('Area name to place the todo in'),
  checklist: z
    .array(z.string())
    .optional()
    .describe('Checklist items inside the todo (requires AWESOME_THINGS_URL_TOKEN)'),
});
export type CreateTodoArgs = z.infer<typeof CreateTodoArgsSchema>;

export const ListTodosArgsSchema = z.object({
  list: lowerEnum(['inbox', 'today', 'anytime', 'upcoming', 'someday', 'logbook']).describe(
    'List to retrieve todos from',
  ),
  status: lowerEnum(['open', 'completed', 'all'])
    .optional()
    .describe('Filter by status (defaults to all)'),
});
export type ListTodosArgs = z.infer<typeof ListTodosArgsSchema>;

const idOrName = (data: { id?: string; name?: string; ids?: string[] }) =>
  data.id || data.name || (data.ids?.length ?? 0) > 0;
const idOrTodoName = (data: { id?: string; todo_name?: string; ids?: string[] }) =>
  data.id || data.todo_name || (data.ids?.length ?? 0) > 0;
const idOrNameMsg = { message: 'Either id, ids or name must be provided' };
const idOrTodoNameMsg = { message: 'Either id, ids or todo_name must be provided' };

/** Every todo operation takes `ids` — trashing seven todos should not be seven calls. */
function batchIds(verb: string) {
  return z
    .array(z.string())
    .optional()
    .describe(`IDs of several todos to ${verb} in one call (batch; use instead of id)`);
}

export const CompleteTodoArgsBaseSchema = z.object({
  id: z.string().optional().describe('ID of the todo to complete'),
  name: z.string().optional().describe('Name of the todo to complete'),
  ids: batchIds('complete'),
});
export const CompleteTodoArgsSchema = CompleteTodoArgsBaseSchema.refine(idOrName, idOrNameMsg);
export type CompleteTodoArgs = z.infer<typeof CompleteTodoArgsSchema>;

export const CancelTodoArgsBaseSchema = z.object({
  id: z.string().optional().describe('ID of the todo to cancel'),
  name: z.string().optional().describe('Name of the todo to cancel'),
  ids: batchIds('cancel'),
});
export const CancelTodoArgsSchema = CancelTodoArgsBaseSchema.refine(idOrName, idOrNameMsg);
export type CancelTodoArgs = z.infer<typeof CancelTodoArgsSchema>;

export const DeleteTodoArgsBaseSchema = z.object({
  id: z.string().optional().describe('ID of the todo to delete'),
  name: z.string().optional().describe('Name of the todo to delete'),
  ids: batchIds('delete'),
});
export const DeleteTodoArgsSchema = DeleteTodoArgsBaseSchema.refine(idOrName, idOrNameMsg);
export type DeleteTodoArgs = z.infer<typeof DeleteTodoArgsSchema>;

export const UpdateTodoArgsBaseSchema = z.object({
  id: z.string().optional().describe('ID of the todo to update'),
  name: z.string().optional().describe('Current name of the todo to update'),
  ids: batchIds('update'),
  new_name: z.string().optional().describe('New name for the todo'),
  new_notes: z.string().optional().describe('New notes for the todo'),
  new_due_date: z
    .string()
    .optional()
    .describe("New due date (YYYY-MM-DD format, or 'none' to clear)"),
  new_tags: z.array(z.string()).optional().describe('New list of tag names'),
  new_when: z
    .string()
    .optional()
    .describe(
      'New \u201cWhen\u201d date: YYYY-MM-DD, today/tomorrow/evening/anytime/someday, ' +
        "YYYY-MM-DD@HH:MM for a reminder, or 'none' to clear",
    ),
  new_checklist: z
    .array(z.string())
    .optional()
    .describe(
      'Replace the checklist inside the todo (empty array clears it; ' +
        'requires AWESOME_THINGS_URL_TOKEN)',
    ),
});
export const UpdateTodoArgsSchema = UpdateTodoArgsBaseSchema.refine(idOrName, idOrNameMsg);
export type UpdateTodoArgs = z.infer<typeof UpdateTodoArgsSchema>;

export const GetTodoArgsSchema = z.object({
  id: z.string().min(1).describe('Things3 id of the todo'),
});
export type GetTodoArgs = z.infer<typeof GetTodoArgsSchema>;

export const SearchTodosArgsSchema = z.object({
  // A blank query matches every todo and times out — refuse it up front.
  query: z
    .string()
    .refine((q) => q.trim().length > 0, { message: 'query must not be blank' })
    .describe('Search query to find todos by name'),
});
export type SearchTodosArgs = z.infer<typeof SearchTodosArgsSchema>;

// ── Project Types ───────────────────────────────────────────────

/** A todo inside `create_project` — a bare name, or the same fields `create_todo` takes. */
export const ProjectTodoSchema = z.union([
  z.string(),
  z.object({
    name: z.string().describe('Name of the todo'),
    notes: z.string().optional().describe('Additional notes for the todo'),
    due_date: z.string().optional().describe('Deadline in YYYY-MM-DD format'),
    when: z.string().optional().describe('When the todo shows up (see create_todo)'),
    tags: z.array(z.string()).optional().describe('List of tag names to apply'),
    checklist: z.array(z.string()).optional().describe('Checklist items inside the todo'),
  }),
]);
export type ProjectTodo = z.infer<typeof ProjectTodoSchema>;

export const CreateProjectArgsSchema = z.object({
  name: z.string().describe('Name of the project'),
  notes: z.string().optional().describe('Additional notes for the project'),
  area: z.string().optional().describe('Area to place the project in'),
  todos: z
    .array(ProjectTodoSchema)
    .optional()
    .describe('Todos to create inside the project — names, or objects with notes/when/tags'),
});
export type CreateProjectArgs = z.infer<typeof CreateProjectArgsSchema>;

export const DeleteProjectArgsBaseSchema = z.object({
  id: z.string().optional().describe('ID of the project to delete'),
  project_name: z.string().optional().describe('Name of the project to delete'),
});
export const DeleteProjectArgsSchema = DeleteProjectArgsBaseSchema.refine(
  (data) => data.id || data.project_name,
  { message: 'Either id or project_name must be provided' },
);
export type DeleteProjectArgs = z.infer<typeof DeleteProjectArgsSchema>;

export const ListProjectsArgsSchema = z.object({
  area: z.string().optional().describe('Filter projects by area name'),
});
export type ListProjectsArgs = z.infer<typeof ListProjectsArgsSchema>;

export const GetProjectTodosArgsBaseSchema = z.object({
  id: z
    .string()
    .optional()
    .describe('ID of the project — the only way to pick one of two projects sharing a name'),
  project_name: z
    .string()
    .optional()
    .describe('Name of the project; an exact-case match wins, an ambiguous name is an error'),
  status: lowerEnum(['open', 'completed', 'all'])
    .optional()
    .describe('Filter by status (defaults to all)'),
});
export const GetProjectTodosArgsSchema = GetProjectTodosArgsBaseSchema.refine(
  (data) => data.id || data.project_name,
  { message: 'Either id or project_name must be provided' },
);
export type GetProjectTodosArgs = z.infer<typeof GetProjectTodosArgsSchema>;

export const GetAreaTodosArgsSchema = z.object({
  area_name: z.string().describe('Name of the area'),
  status: lowerEnum(['open', 'completed', 'all'])
    .optional()
    .describe('Filter by status (defaults to all)'),
});
export type GetAreaTodosArgs = z.infer<typeof GetAreaTodosArgsSchema>;

export const UpdateProjectArgsSchema = z.object({
  project_name: z.string().describe('Current name of the project to update'),
  new_name: z.string().optional().describe('New name for the project'),
  new_notes: z.string().optional().describe('New notes for the project'),
  new_due_date: z
    .string()
    .optional()
    .describe("New due date (YYYY-MM-DD format, or 'none' to clear)"),
  new_tags: z.array(z.string()).optional().describe('New list of tag names (empty array clears)'),
  new_area: z.string().optional().describe("New area for the project ('none' to detach)"),
});
export type UpdateProjectArgs = z.infer<typeof UpdateProjectArgsSchema>;

// ── List/Utility Types ──────────────────────────────────────────

export const ListTagsArgsSchema = z.object({});
export type ListTagsArgs = z.infer<typeof ListTagsArgsSchema>;

export const ListAreasArgsSchema = z.object({});
export type ListAreasArgs = z.infer<typeof ListAreasArgsSchema>;

export const CreateAreaArgsSchema = z.object({
  name: z.string().trim().min(1).describe('Name of the area'),
});
export type CreateAreaArgs = z.infer<typeof CreateAreaArgsSchema>;

// ── Move Types ──────────────────────────────────────────────────

export const MoveTodoArgsBaseSchema = z.object({
  id: z.string().optional().describe('ID of the todo to move'),
  todo_name: z.string().optional().describe('Name of the todo to move'),
  ids: batchIds('move'),
  destination: lowerEnum(['inbox', 'today', 'evening', 'anytime', 'upcoming', 'someday']).describe(
    'Destination list',
  ),
});
export const MoveTodoArgsSchema = MoveTodoArgsBaseSchema.refine(idOrTodoName, idOrTodoNameMsg);
export type MoveTodoArgs = z.infer<typeof MoveTodoArgsSchema>;

export const MoveTodoToProjectArgsBaseSchema = z.object({
  id: z.string().optional().describe('ID of the todo to move'),
  todo_name: z.string().optional().describe('Name of the todo to move'),
  ids: batchIds('move'),
  project_name: z.string().describe('Name of the target project'),
});
export const MoveTodoToProjectArgsSchema = MoveTodoToProjectArgsBaseSchema.refine(
  idOrTodoName,
  idOrTodoNameMsg,
);
export type MoveTodoToProjectArgs = z.infer<typeof MoveTodoToProjectArgsSchema>;

export const MoveTodoToAreaArgsBaseSchema = z.object({
  id: z.string().optional().describe('ID of the todo to move'),
  todo_name: z.string().optional().describe('Name of the todo to move'),
  ids: batchIds('move'),
  area_name: z.string().describe('Name of the target area'),
});
export const MoveTodoToAreaArgsSchema = MoveTodoToAreaArgsBaseSchema.refine(
  idOrTodoName,
  idOrTodoNameMsg,
);
export type MoveTodoToAreaArgs = z.infer<typeof MoveTodoToAreaArgsSchema>;

export const MoveProjectToAreaArgsSchema = z.object({
  project_name: z.string().describe('Name of the project to move'),
  area_name: z.string().describe('Name of the target area'),
});
export type MoveProjectToAreaArgs = z.infer<typeof MoveProjectToAreaArgsSchema>;

export const RemoveTodoFromProjectArgsBaseSchema = z.object({
  id: z.string().optional().describe('ID of the todo to remove from its project'),
  todo_name: z.string().optional().describe('Name of the todo to remove from its project'),
  ids: batchIds('detach'),
});
export const RemoveTodoFromProjectArgsSchema = RemoveTodoFromProjectArgsBaseSchema.refine(
  idOrTodoName,
  idOrTodoNameMsg,
);
export type RemoveTodoFromProjectArgs = z.infer<typeof RemoveTodoFromProjectArgsSchema>;

export const RemoveProjectFromAreaArgsSchema = z.object({
  project_name: z.string().describe('Name of the project to remove from its area'),
});
export type RemoveProjectFromAreaArgs = z.infer<typeof RemoveProjectFromAreaArgsSchema>;

// ── JSON Schemas for MCP Tool Registration ──────────────────────

export const toolSchemas = {
  create_todo: {
    type: 'object' as const,
    properties: {
      name: { type: 'string', description: 'Name of the todo' },
      notes: { type: 'string', description: 'Additional notes for the todo' },
      due_date: { type: 'string', description: 'Deadline in YYYY-MM-DD format (shown in red)' },
      when: {
        type: 'string',
        description:
          'When the todo shows up: YYYY-MM-DD, or today/tomorrow/evening/anytime/someday. Add a time for a phone notification: 2026-09-12@11:00. This is Things\u2019 "When", not the deadline',
      },
      tags: {
        type: 'array',
        items: { type: 'string' },
        description: 'List of tag names to apply',
      },
      list: {
        type: 'string',
        enum: ['inbox', 'today', 'evening', 'anytime', 'someday'],
        description: 'Target list (defaults to inbox). With project: also moves todo to this list',
      },
      project: {
        type: 'string',
        description: 'Project name to create the todo in',
      },
      area: {
        type: 'string',
        description: 'Area name to place the todo in',
      },
      checklist: {
        type: 'array',
        items: { type: 'string' },
        description: 'Checklist items inside the todo (requires AWESOME_THINGS_URL_TOKEN)',
      },
    },
    required: ['name'],
  },
  list_todos: {
    type: 'object' as const,
    properties: {
      list: {
        type: 'string',
        enum: ['inbox', 'today', 'anytime', 'upcoming', 'someday', 'logbook'],
        description: 'List to retrieve todos from',
      },
      status: {
        type: 'string',
        enum: ['open', 'completed', 'all'],
        description: 'Filter by status (defaults to all)',
      },
    },
    required: ['list'],
  },
  complete_todo: {
    type: 'object' as const,
    properties: {
      id: { type: 'string', description: 'ID of the todo to complete' },
      name: { type: 'string', description: 'Name of the todo to complete' },
      ids: {
        type: 'array',
        items: { type: 'string' },
        description: 'IDs of several todos to complete in one call (batch; use instead of id)',
      },
    },
    required: [] as string[],
  },
  cancel_todo: {
    type: 'object' as const,
    properties: {
      id: { type: 'string', description: 'ID of the todo to cancel' },
      name: { type: 'string', description: 'Name of the todo to cancel' },
      ids: {
        type: 'array',
        items: { type: 'string' },
        description: 'IDs of several todos to cancel in one call (batch; use instead of id)',
      },
    },
    required: [] as string[],
  },
  delete_todo: {
    type: 'object' as const,
    properties: {
      id: { type: 'string', description: 'ID of the todo to delete' },
      name: { type: 'string', description: 'Name of the todo to delete' },
      ids: {
        type: 'array',
        items: { type: 'string' },
        description: 'IDs of several todos to delete in one call (batch; use instead of id)',
      },
    },
    required: [] as string[],
  },
  update_todo: {
    type: 'object' as const,
    properties: {
      id: { type: 'string', description: 'ID of the todo to update' },
      name: { type: 'string', description: 'Current name of the todo to update' },
      ids: {
        type: 'array',
        items: { type: 'string' },
        description: 'IDs of several todos to update in one call (batch; use instead of id)',
      },
      new_name: { type: 'string', description: 'New name for the todo' },
      new_notes: { type: 'string', description: 'New notes for the todo' },
      new_due_date: {
        type: 'string',
        description: "New due date (YYYY-MM-DD format, or 'none' to clear)",
      },
      new_tags: {
        type: 'array',
        items: { type: 'string' },
        description: 'New list of tag names',
      },
      new_when: {
        type: 'string',
        description:
          'New \u201cWhen\u201d date: YYYY-MM-DD, today/tomorrow/evening/anytime/someday, ' +
          "YYYY-MM-DD@HH:MM for a reminder, or 'none' to clear",
      },
      new_checklist: {
        type: 'array',
        items: { type: 'string' },
        description:
          'Replace the checklist inside the todo (empty array clears it; ' +
          'requires AWESOME_THINGS_URL_TOKEN)',
      },
    },
    required: [] as string[],
  },
  get_todo: {
    type: 'object' as const,
    properties: {
      id: { type: 'string', description: 'Things3 id of the todo' },
    },
    required: ['id'],
  },
  search_todos: {
    type: 'object' as const,
    properties: {
      query: {
        type: 'string',
        pattern: '\\S',
        description: 'Search query to find todos by name',
      },
    },
    required: ['query'],
  },
  create_project: {
    type: 'object' as const,
    properties: {
      name: { type: 'string', description: 'Name of the project' },
      notes: { type: 'string', description: 'Additional notes for the project' },
      area: { type: 'string', description: 'Area to place the project in' },
      todos: {
        type: 'array',
        items: {
          oneOf: [
            { type: 'string', description: 'Todo name' },
            {
              type: 'object',
              properties: {
                name: { type: 'string', description: 'Name of the todo' },
                notes: { type: 'string', description: 'Additional notes for the todo' },
                due_date: { type: 'string', description: 'Deadline in YYYY-MM-DD format' },
                when: { type: 'string', description: 'When the todo shows up (see create_todo)' },
                tags: {
                  type: 'array',
                  items: { type: 'string' },
                  description: 'List of tag names to apply',
                },
                checklist: {
                  type: 'array',
                  items: { type: 'string' },
                  description: 'Checklist items inside the todo',
                },
              },
              required: ['name'],
            },
          ],
        },
        description: 'Todos to create inside the project — names, or objects with notes/when/tags',
      },
    },
    required: ['name'],
  },
  delete_project: {
    type: 'object' as const,
    properties: {
      id: { type: 'string', description: 'ID of the project to delete' },
      project_name: { type: 'string', description: 'Name of the project to delete' },
    },
    required: [] as string[],
  },
  update_project: {
    type: 'object' as const,
    properties: {
      project_name: { type: 'string', description: 'Current name of the project to update' },
      new_name: { type: 'string', description: 'New name for the project' },
      new_notes: { type: 'string', description: 'New notes for the project' },
      new_due_date: {
        type: 'string',
        description: "New due date (YYYY-MM-DD format, or 'none' to clear)",
      },
      new_tags: {
        type: 'array',
        items: { type: 'string' },
        description: 'New list of tag names (empty array clears)',
      },
      new_area: { type: 'string', description: "New area for the project ('none' to detach)" },
    },
    required: ['project_name'],
  },
  list_projects: {
    type: 'object' as const,
    properties: {
      area: { type: 'string', description: 'Filter projects by area name' },
    },
    required: [] as string[],
  },
  get_project_todos: {
    type: 'object' as const,
    properties: {
      id: { type: 'string', description: 'ID of the project' },
      project_name: {
        type: 'string',
        description: 'Name of the project; an exact-case match wins, an ambiguous name is an error',
      },
      status: {
        type: 'string',
        enum: ['open', 'completed', 'all'],
        description: 'Filter by status (defaults to all)',
      },
    },
    required: [] as string[],
  },
  get_area_todos: {
    type: 'object' as const,
    properties: {
      area_name: { type: 'string', description: 'Name of the area' },
      status: {
        type: 'string',
        enum: ['open', 'completed', 'all'],
        description: 'Filter by status (defaults to all)',
      },
    },
    required: ['area_name'],
  },
  list_tags: {
    type: 'object' as const,
    properties: {},
    required: [] as string[],
  },
  list_areas: {
    type: 'object' as const,
    properties: {},
    required: [] as string[],
  },
  create_area: {
    type: 'object' as const,
    properties: {
      name: { type: 'string', pattern: '\\S', description: 'Name of the area' },
    },
    required: ['name'],
  },
  move_todo: {
    type: 'object' as const,
    properties: {
      id: { type: 'string', description: 'ID of the todo to move' },
      todo_name: { type: 'string', description: 'Name of the todo to move' },
      ids: {
        type: 'array',
        items: { type: 'string' },
        description: 'IDs of several todos to move in one call (batch; use instead of id)',
      },
      destination: {
        type: 'string',
        enum: ['inbox', 'today', 'evening', 'anytime', 'upcoming', 'someday'],
        description: 'Destination list',
      },
    },
    required: ['destination'],
  },
  move_todo_to_project: {
    type: 'object' as const,
    properties: {
      id: { type: 'string', description: 'ID of the todo to move' },
      todo_name: { type: 'string', description: 'Name of the todo to move' },
      ids: {
        type: 'array',
        items: { type: 'string' },
        description: 'IDs of several todos to move in one call (batch; use instead of id)',
      },
      project_name: { type: 'string', description: 'Name of the target project' },
    },
    required: ['project_name'],
  },
  move_todo_to_area: {
    type: 'object' as const,
    properties: {
      id: { type: 'string', description: 'ID of the todo to move' },
      todo_name: { type: 'string', description: 'Name of the todo to move' },
      ids: {
        type: 'array',
        items: { type: 'string' },
        description: 'IDs of several todos to move in one call (batch; use instead of id)',
      },
      area_name: { type: 'string', description: 'Name of the target area' },
    },
    required: ['area_name'],
  },
  move_project_to_area: {
    type: 'object' as const,
    properties: {
      project_name: { type: 'string', description: 'Name of the project to move' },
      area_name: { type: 'string', description: 'Name of the target area' },
    },
    required: ['project_name', 'area_name'],
  },
  remove_todo_from_project: {
    type: 'object' as const,
    properties: {
      id: { type: 'string', description: 'ID of the todo to remove from its project' },
      todo_name: {
        type: 'string',
        description: 'Name of the todo to remove from its project',
      },
      ids: {
        type: 'array',
        items: { type: 'string' },
        description: 'IDs of several todos to detach in one call (batch; use instead of id)',
      },
    },
    required: [] as string[],
  },
  remove_project_from_area: {
    type: 'object' as const,
    properties: {
      project_name: {
        type: 'string',
        description: 'Name of the project to remove from its area',
      },
    },
    required: ['project_name'],
  },
};
