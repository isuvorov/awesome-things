/**
 * A block for Rex's init.lua: one key opens `awesome-things watch` in a pane on the right, in
 * the folder of the program running in the current pane — the agent's folder, so the pane shows
 * that agent's plan. Rex's API (superlogical.com/rex/docs/reference/lua, `rex api describe
 * session.new_split`): `new_split` with a terminal block whose `cwd` must be set — left out,
 * the new terminal starts in the home directory and `watch` would show the wrong folder.
 */

export const REX_KEY = 'cmd+alt+w';
export const REX_ACTION = 'awesome_things_watch';

export const REX_SNIPPET = `-- ###-begin-awesome-things-rex-###
-- awesome-things: ${REX_KEY} opens the Things plan of this pane's folder in a pane on the right.
-- Also in the command palette: "Things plan of this folder". Install: awesome-things rex
rex.action{
  name     = "${REX_ACTION}",
  title    = "Things plan of this folder",
  category = "awesome-things",
  run      = function(ctx)
    local cwd
    -- The folder of the program running here (the agent, a shell), not where Rex started.
    if rex.exec and rex.exec.session then
      local r = rex.exec.session({ "pwd" }, { block = ctx.block_id })
      if r and r.ok then cwd = (r.stdout:gsub("%s+$", "")) end
    end
    if not cwd or cwd == "" then
      local r = rex.block.call("com.superlogical.terminal", "pwd", { block_id = ctx.block_id })
      if r then cwd = r.pwd or r.cwd or r.path end
    end
    local _, err = rex.session.new_split{
      session_id = ctx.session_id,
      anchor_id  = ctx.block_id,
      direction  = "horizontal",
      side       = "after",
      ratio      = 0.62,
      focus      = false,
      layout     = rex.layout.block{
        flavor  = "com.superlogical.terminal.shell",
        options = {
          command = { "awesome-things", "watch" },
          cwd     = cwd,
          exit    = { on_completion = false },
        },
      },
    }
    if err ~= nil then error(err, 0) end
  end,
}
rex.bind("${REX_KEY}", "${REX_ACTION}")
-- ###-end-awesome-things-rex-###
`;
