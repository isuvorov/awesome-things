import { describe, expect, test } from 'bun:test';
import { REX_ACTION, REX_KEY, REX_SNIPPET } from '../src/tools/rex.js';

/** Rex runs Lua 5.1; LuaJIT speaks it. CI without luajit skips the run, never the content checks. */
const luajit = Bun.which('luajit');

/** Runs the snippet against a fake `rex` and prints what it handed to `new_split`. */
function harness(execSession: string, blockCall: string): string {
  return `
local captured = {}
local actions, binds = {}, {}
rex = {
  action = function(spec) actions[spec.name] = spec end,
  bind = function(key, action) binds[key] = action end,
  exec = { session = ${execSession} },
  block = { call = ${blockCall} },
  layout = { block = function(t) return { block = t } end },
  session = { new_split = function(args) captured.split = args; return {}, nil end },
}
${REX_SNIPPET}
assert(binds["${REX_KEY}"] == "${REX_ACTION}", "key not bound")
actions["${REX_ACTION}"].run({ session_id = "S", block_id = "B" })
local s = captured.split
local o = s.layout.block.options
io.write(table.concat({ s.session_id, s.anchor_id, s.direction, s.side, tostring(s.focus),
  s.layout.block.flavor, table.concat(o.command, " "), tostring(o.cwd) }, "|"))
`;
}

async function run(lua: string): Promise<string> {
  const proc = Bun.spawn([luajit!, '-'], {
    stdin: new Blob([lua]),
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [out, err] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  if ((await proc.exited) !== 0) throw new Error(err);
  return out;
}

describe('Rex snippet', () => {
  test('binds the key to an action that splits with watch', () => {
    expect(REX_SNIPPET).toContain(`rex.bind("${REX_KEY}", "${REX_ACTION}")`);
    expect(REX_SNIPPET).toContain('command = { "awesome-things", "watch" }');
    expect(REX_SNIPPET).toContain('rex.session.new_split{');
  });

  test.skipIf(!luajit)(
    'splits right of this pane, in the folder of the program running here',
    async () => {
      const out = await run(
        harness(
          `function(argv, opts) assert(argv[1] == "pwd" and opts.block == "B"); return { ok = true, stdout = "/Users/me/projects/app\\n" } end`,
          'function() error("not needed") end',
        ),
      );
      expect(out).toBe(
        'S|B|horizontal|after|false|com.superlogical.terminal.shell|awesome-things watch|/Users/me/projects/app',
      );
    },
  );

  test.skipIf(!luajit)('without rex.exec.session it asks the terminal for its pwd', async () => {
    const out = await run(
      harness(
        'nil',
        'function(creator, method, args) assert(method == "pwd" and args.block_id == "B"); return { pwd = "/x/repo" } end',
      ),
    );
    expect(out.split('|').at(-1)).toBe('/x/repo');
  });
});
