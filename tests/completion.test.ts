import { describe, expect, test } from 'bun:test';
import {
  BIN_NAMES,
  cleanCompletions,
  completionScript,
  detectShell,
} from '../src/tools/completion.js';

describe('completion script', () => {
  test('zsh registers every bin name and loads compinit when the rc has not', () => {
    const script = completionScript('zsh');
    expect(script).toContain('compdef _awesome_things_completions awesome-things things thi');
    expect(script).toContain('autoload -Uz compinit && compinit');
    expect(script).toContain('awesome-things --get-yargs-completions "$');
  });

  test('bash registers every bin name and runs on bash 3.2 (no mapfile)', () => {
    const script = completionScript('bash');
    expect(script).toContain(
      'complete -o bashdefault -o default -F _awesome_things_completions awesome-things things thi',
    );
    expect(script).not.toContain('mapfile');
  });

  test('--fpath: a completion file — #compdef first, no compdef or compinit call', () => {
    const file = completionScript('zsh', { fpath: true });
    expect(file.split('\n')[0]).toBe('#compdef awesome-things things thi');
    expect(file).not.toContain('compdef _');
    expect(file).not.toContain('compinit');
    expect(file).toContain("_describe 'values' reply");
    expect(() => completionScript('bash', { fpath: true })).toThrow('zsh');
  });

  test('the bin names match package.json', async () => {
    const pkg = await Bun.file(new URL('../package.json', import.meta.url)).json();
    expect(Object.keys(pkg.bin).sort()).toEqual([...BIN_NAMES].sort());
  });

  test('the shell comes from $SHELL', () => {
    expect(detectShell('/bin/zsh')).toBe('zsh');
    expect(detectShell('/opt/homebrew/bin/bash')).toBe('bash');
    expect(detectShell('')).toBe('bash');
  });
});

describe('cleanCompletions', () => {
  test('drops the --a form yargs gives one-letter aliases, keeps everything else', () => {
    expect(
      cleanCompletions([
        '--area:Watch an area',
        '--a:Watch an area',
        '--t',
        'today',
        'watch:Live view',
      ]),
    ).toEqual(['--area:Watch an area', 'today', 'watch:Live view']);
  });
});
