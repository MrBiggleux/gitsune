/** Hooks que Gitsune lance lors de ses propres opérations (voir crates/gitsune-core/hooks.rs). */
export const RUN_BY_GITSUNE = new Set([
  'pre-commit',
  'prepare-commit-msg',
  'commit-msg',
  'post-commit',
  'pre-merge-commit',
  'post-merge',
  'pre-rebase',
  'post-rewrite',
  'post-checkout',
  'post-index-change',
  'pre-push',
  'reference-transaction',
]);

/** Hooks reconnus par Git (même liste que `KNOWN_HOOKS` dans hooks.rs). */
export const KNOWN_HOOKS = [
  'applypatch-msg',
  'pre-applypatch',
  'post-applypatch',
  'pre-commit',
  'pre-merge-commit',
  'prepare-commit-msg',
  'commit-msg',
  'post-commit',
  'pre-rebase',
  'post-checkout',
  'post-merge',
  'pre-push',
  'pre-receive',
  'update',
  'proc-receive',
  'post-receive',
  'post-update',
  'reference-transaction',
  'push-to-checkout',
  'pre-auto-gc',
  'post-rewrite',
  'sendemail-validate',
  'fsmonitor-watchman',
  'p4-changelist',
  'p4-prepare-changelist',
  'p4-post-changelist',
  'p4-pre-submit',
  'post-index-change',
];

/** Langage d'un script, d'après sa ligne `#!` (sans ligne : shell, comme Git sous Windows). */
export type ScriptLanguage = 'shell' | 'python' | 'javascript' | 'ruby' | 'perl' | 'powershell';

export function scriptLanguage(text: string): ScriptLanguage {
  const shebang = /^#!\s*(\S+)(?:\s+(?:-\S+\s+)*(\S+))?/.exec(text.split('\n', 1)[0]);
  if (!shebang) return 'shell';
  // `#!/usr/bin/env python3` : l'interpréteur est le mot suivant `env`.
  const program = (/(?:^|\/)env$/.test(shebang[1]) ? (shebang[2] ?? '') : shebang[1])
    .split('/')
    .pop()!;
  if (/^python/.test(program)) return 'python';
  if (/^(node|deno|bun)$/.test(program)) return 'javascript';
  if (/^ruby/.test(program)) return 'ruby';
  if (/^perl/.test(program)) return 'perl';
  if (/^(pwsh|powershell)/.test(program)) return 'powershell';
  return 'shell';
}

/**
 * Lignes « `$1` : description » d'un texte d'aide sur les paramètres d'un hook
 * (`hooks.params.*`) : les autres lignes (entrée standard, code de sortie) sont ignorées.
 */
export function hookArguments(params: string): { name: string; detail: string }[] {
  return params
    .split('\n')
    .map((line) => /^(\$\d)\s*:\s*(.+)$/.exec(line.trim()))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => ({ name: m[1], detail: m[2] }));
}

/** Contenu d'un nouveau hook : `#!/bin/sh`, son rôle en commentaire, puis `exit 0`. */
export function hookTemplate(name: string, params: string): string {
  const comment = params
    .split('\n')
    .map((line) => `# ${line}`.trimEnd())
    .join('\n');
  return `#!/bin/sh\n# ${name}\n${comment}\n\nexit 0\n`;
}
