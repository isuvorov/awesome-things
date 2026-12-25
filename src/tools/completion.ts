/**
 * Shell completion for every name the package installs. yargs does the work — the script only
 * asks `awesome-things --get-yargs-completions <words>` — but its own script registers one
 * name, and `things` / `thi` are the ones people type.
 */

/** The `bin` names in package.json. */
export const BIN_NAMES = ['awesome-things', 'things', 'thi'] as const;

export type CompletionShell = 'zsh' | 'bash';

/** `zsh` when the login shell is zsh, otherwise `bash`. */
export function detectShell(shell: string | undefined = process.env.SHELL): CompletionShell {
  return shell?.split('/').pop() === 'zsh' ? 'zsh' : 'bash';
}

const ZSH = `###-begin-awesome-things-completions-###
# awesome-things, things, thi — Tab completion. Install: awesome-things completion >> ~/.zshrc
(( $+functions[compdef] )) || { autoload -Uz compinit && compinit }
_awesome_things_completions() {
  local reply
  local si=$IFS
  IFS=$'\\n' reply=($(COMP_CWORD="$((CURRENT-1))" COMP_LINE="$BUFFER" COMP_POINT="$CURSOR" awesome-things --get-yargs-completions "\${words[@]}"))
  IFS=$si
  if [[ \${#reply} -gt 0 ]]; then
    _describe 'values' reply
  else
    _default
  fi
}
compdef _awesome_things_completions ${BIN_NAMES.join(' ')}
###-end-awesome-things-completions-###
`;

// No `mapfile`: macOS still ships bash 3.2, where yargs' own bash script fails. Completions are
// commands, flags and choices — no spaces — so plain word splitting is enough.
const BASH = `###-begin-awesome-things-completions-###
# awesome-things, things, thi — Tab completion. Install: awesome-things completion >> ~/.bashrc
_awesome_things_completions() {
  local cur_word="\${COMP_WORDS[COMP_CWORD]}"
  local words
  words="$(awesome-things --get-yargs-completions "\${COMP_WORDS[@]}" | cut -d: -f1)"
  COMPREPLY=($(compgen -W "\${words}" -- "\${cur_word}"))
  return 0
}
complete -o bashdefault -o default -F _awesome_things_completions ${BIN_NAMES.join(' ')}
###-end-awesome-things-completions-###
`;

/**
 * The same zsh completion as a file for a \`$fpath\` directory: \`#compdef\` on the first line and
 * the body of the completion function, nothing else. For setups that fill \`fpath\` and let
 * oh-my-zsh run \`compinit\` later — sourcing the script there would run \`compinit\` a second time.
 */
const ZSH_FPATH = `#compdef ${BIN_NAMES.join(' ')}
# awesome-things, things, thi — Tab completion as a $fpath file.
# Install: awesome-things completion --fpath > <a directory in $fpath>/_awesome-things
local reply
local si=$IFS
IFS=$'\\n' reply=($(COMP_CWORD="$((CURRENT-1))" COMP_LINE="$BUFFER" COMP_POINT="$CURSOR" awesome-things --get-yargs-completions "\${words[@]}"))
IFS=$si
if [[ \${#reply} -gt 0 ]]; then
  _describe 'values' reply
else
  _default
fi
`;

export function completionScript(
  shell: CompletionShell,
  options: { fpath?: boolean } = {},
): string {
  if (options.fpath) {
    if (shell !== 'zsh') throw new Error('--fpath is a zsh thing: bash has no $fpath');
    return ZSH_FPATH;
  }
  return shell === 'zsh' ? ZSH : BASH;
}

/**
 * yargs lists a one-letter alias as `--a` — not an option anyone can type. The real `-a` is
 * already covered by its long form, so these entries go.
 */
export function cleanCompletions(completions: string[]): string[] {
  return completions.filter((entry) => !/^--[A-Za-z](?::|$)/.test(entry));
}
