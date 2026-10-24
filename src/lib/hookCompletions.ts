/**
 * Auto-complétion de l'éditeur de hooks (scripts shell) : mots-clés et modèles (`if`,
 * `for`, `case`…), commandes courantes, sous-commandes et options de `git`, variables
 * (`$1` selon le hook, `$GIT_DIR`, celles définies dans le script).
 *
 * Chargé seulement avec l'éditeur (CodeMirror, à la demande).
 */
import {
  snippetCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
  type CompletionSource,
} from '@codemirror/autocomplete';
import { hookArguments } from './hooks';

/** Textes affichés à côté des propositions (traduits par l'appelant). */
export interface HookCompletionTexts {
  /** Paramètres du hook édité (`hooks.params.*`). */
  params: string;
  snippets: Record<SnippetName, string>;
  variables: Record<'gitDir' | 'indexFile' | 'status' | 'count' | 'all' | 'script', string>;
}

type SnippetName =
  'if' | 'ifElse' | 'for' | 'while' | 'case' | 'function' | 'stagedFiles' | 'readInput' | 'fail';

const KEYWORDS = [
  'if',
  'then',
  'elif',
  'else',
  'fi',
  'for',
  'in',
  'do',
  'done',
  'while',
  'until',
  'case',
  'esac',
  'function',
  'return',
  'break',
  'continue',
  'local',
  'export',
  'readonly',
  'shift',
];

const COMMANDS = [
  'echo',
  'printf',
  'exit',
  'test',
  'read',
  'cd',
  'set',
  'unset',
  'trap',
  'eval',
  'exec',
  'command',
  'true',
  'false',
  'git',
  'grep',
  'sed',
  'awk',
  'cut',
  'tr',
  'head',
  'tail',
  'wc',
  'sort',
  'uniq',
  'xargs',
  'find',
  'cat',
  'basename',
  'dirname',
  'mkdir',
  'rm',
  'cp',
  'mv',
  'npm',
  'npx',
  'cargo',
  'dotnet',
];

/** Sous-commandes de `git` utiles dans un hook, et leurs options courantes. */
const GIT: Record<string, string[]> = {
  add: ['--all', '--update', '--patch'],
  branch: ['--show-current', '--list', '--merged', '--contains'],
  'cat-file': ['-p', '-t', '-e'],
  checkout: ['--'],
  commit: ['--amend', '--no-verify', '--message'],
  config: ['--get', '--bool', '--global', '--local'],
  describe: ['--tags', '--abbrev=0', '--always'],
  diff: [
    '--cached',
    '--staged',
    '--name-only',
    '--name-status',
    '--diff-filter=ACM',
    '--check',
    '--quiet',
    '--exit-code',
    '--stat',
  ],
  'diff-index': ['--cached', '--name-only', '--check', 'HEAD'],
  fetch: ['--prune', '--tags'],
  'for-each-ref': ['--format=', '--merged'],
  'hash-object': ['-w', '--stdin'],
  'interpret-trailers': ['--trailer', '--in-place', '--parse'],
  log: ['--oneline', '--format=', '--max-count=', '--no-merges'],
  'ls-files': ['--modified', '--others', '--exclude-standard', '--cached'],
  'merge-base': ['--is-ancestor', '--fork-point'],
  push: ['--no-verify', '--tags', '--force-with-lease'],
  'rev-list': ['--count', '--max-count=', '--no-merges'],
  'rev-parse': ['--abbrev-ref', '--show-toplevel', '--git-dir', '--verify', '--short', 'HEAD'],
  show: ['--name-only', '--format=', '--stat'],
  stash: ['push', 'pop', '--keep-index', '--include-untracked'],
  status: ['--porcelain', '--short', '--branch'],
  'symbolic-ref': ['--short', 'HEAD'],
  tag: ['--list', '--points-at'],
  'update-index': ['--refresh', '--really-refresh'],
  var: ['GIT_AUTHOR_IDENT', 'GIT_COMMITTER_IDENT'],
};

/** Hooks qui reçoivent des lignes sur l'entrée standard, et les noms de leurs champs. */
const STDIN_FIELDS: Record<string, string[]> = {
  'pre-push': ['local_ref', 'local_sha', 'remote_ref', 'remote_sha'],
  'post-rewrite': ['old_sha', 'new_sha'],
  'reference-transaction': ['old_sha', 'new_sha', 'ref'],
  'pre-receive': ['old_sha', 'new_sha', 'ref'],
  'post-receive': ['old_sha', 'new_sha', 'ref'],
};

/** Variables définies dans le script : `nom=`, `read nom…`, `for nom in`, `local nom`. */
export function scriptVariables(text: string): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(/(?:^|[\s;(])(?:local\s+|export\s+|readonly\s+)?([A-Za-z_]\w*)=/g))
    found.add(m[1]);
  for (const m of text.matchAll(/\bread\s+(?:-\w+\s+)*([A-Za-z_][\w ]*)/g))
    for (const name of m[1].trim().split(/\s+/)) found.add(name);
  for (const m of text.matchAll(/\bfor\s+([A-Za-z_]\w*)\s+in\b/g)) found.add(m[1]);
  return [...found];
}

function snippets(hook: string, texts: HookCompletionTexts['snippets']): Completion[] {
  const make = (label: string, template: string, detail: string) =>
    snippetCompletion(template, { label, detail, type: 'keyword', boost: 1 });
  const list = [
    make('if', 'if ${condition}; then\n\t${}\nfi', texts.if),
    make('if', 'if ${condition}; then\n\t${}\nelse\n\t${}\nfi', texts.ifElse),
    make('for', 'for ${item} in ${list}; do\n\t${}\ndone', texts.for),
    make('while', 'while ${condition}; do\n\t${}\ndone', texts.while),
    make('case', 'case ${word} in\n\t${pattern})\n\t\t${}\n\t\t;;\nesac', texts.case),
    make('function', '${name}() {\n\t${}\n}', texts.function),
    make(
      'staged',
      'files=$(git diff --cached --name-only --diff-filter=ACM)${}',
      texts.stagedFiles,
    ),
    make('fail', 'echo "${message}" >&2\nexit 1', texts.fail),
  ];
  const fields = STDIN_FIELDS[hook];
  if (fields)
    list.push(
      make(
        'while',
        `while read -r ${fields.map((f) => `\${${f}}`).join(' ')}; do\n\t\${}\ndone`,
        texts.readInput,
      ),
    );
  return list;
}

/**
 * Source de propositions pour un hook shell. Rien dans un commentaire ; après `$` : les
 * variables ; après `git ` : les sous-commandes, puis leurs options ; sinon les mots-clés,
 * modèles et commandes.
 */
export function hookCompletions(hook: string, texts: HookCompletionTexts): CompletionSource {
  const snippetList = snippets(hook, texts.snippets);
  const words: Completion[] = [
    ...snippetList,
    ...KEYWORDS.map((label) => ({ label, type: 'keyword' })),
    ...COMMANDS.map((label) => ({ label, type: 'function' })),
  ];
  const subcommands: Completion[] = Object.keys(GIT).map((label) => ({ label, type: 'method' }));
  const fixed: Completion[] = [
    ...hookArguments(texts.params).map(({ name, detail }) => ({
      label: name,
      detail,
      type: 'variable',
      boost: 2,
    })),
    { label: '$GIT_DIR', detail: texts.variables.gitDir, type: 'constant' },
    { label: '$GIT_INDEX_FILE', detail: texts.variables.indexFile, type: 'constant' },
    { label: '$?', detail: texts.variables.status, type: 'constant' },
    { label: '$#', detail: texts.variables.count, type: 'constant' },
    { label: '$@', detail: texts.variables.all, type: 'constant' },
    { label: '$0', detail: texts.variables.script, type: 'constant' },
    ...['$HOME', '$PATH', '$PWD'].map((label) => ({ label, type: 'constant' })),
  ];

  return (context: CompletionContext): CompletionResult | null => {
    const line = context.state.doc.lineAt(context.pos);
    const before = line.text.slice(0, context.pos - line.from);
    // Commentaire (et ligne `#!`) : pas de proposition. `$#` n'en est pas un.
    if (/(^|\s)#/.test(before.replace(/\$#/g, ''))) return null;

    const variable = /\$\{?[\w?#@]*$/.exec(before);
    if (variable) {
      const braces = variable[0].startsWith('${');
      const own = scriptVariables(context.state.doc.toString()).map((name) => ({
        label: `$${name}`,
        type: 'variable',
      }));
      const options = [...fixed, ...own].map((o) =>
        braces ? { ...o, label: o.label.slice(1), apply: `${o.label.slice(1)}}` } : o,
      );
      return {
        from: line.from + variable.index + (braces ? 2 : 0),
        options,
        validFor: braces ? /^[\w?#@]*$/ : /^\$[\w?#@]*$/,
      };
    }

    const option = /\bgit\s+([\w-]+)\s(?:.*\s)?(-[\w=-]*|[A-Z_]*)$/.exec(before);
    if (option && GIT[option[1]] && (option[2] || context.explicit)) {
      return {
        from: context.pos - option[2].length,
        options: GIT[option[1]].map((label) => ({ label, type: 'property' })),
        validFor: /^[\w=-]*$/,
      };
    }

    const sub = /\bgit\s+([\w-]*)$/.exec(before);
    if (sub) {
      return { from: context.pos - sub[1].length, options: subcommands, validFor: /^[\w-]*$/ };
    }

    const word = context.matchBefore(/[\w-]+/);
    if (!word && !context.explicit) return null;
    return { from: word?.from ?? context.pos, options: words, validFor: /^[\w-]*$/ };
  };
}
