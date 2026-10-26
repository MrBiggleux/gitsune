/**
 * Bibliothèque de modèles de hooks (Réglages › Hooks › Modèles) : scripts `sh` prêts à
 * l'emploi, dans `hookTemplates/*.sh` (exécutés pour de vrai par les tests du moteur,
 * `crates/gitsune-core/tests/hook_templates.rs`). Noms et descriptions : `hooks.templates`.
 */
import conventionalCommits from './hookTemplates/conventional-commits.sh?raw';
import dependenciesChanged from './hookTemplates/dependencies-changed.sh?raw';
import diffCheck from './hookTemplates/diff-check.sh?raw';
import dotnetFormat from './hookTemplates/dotnet-format.sh?raw';
import largeFiles from './hookTemplates/large-files.sh?raw';
import protectBranches from './hookTemplates/protect-branches.sh?raw';
import runTests from './hookTemplates/run-tests.sh?raw';
import secrets from './hookTemplates/secrets.sh?raw';
import sortCsproj from './hookTemplates/sort-csproj.sh?raw';
import sortUsings from './hookTemplates/sort-usings.sh?raw';
import ticketFromBranch from './hookTemplates/ticket-from-branch.sh?raw';
import ticketReference from './hookTemplates/ticket-reference.sh?raw';

export type HookTemplateCategory = 'dotnet' | 'messages' | 'quality' | 'push';

export type HookTemplateId =
  | 'sortUsings'
  | 'sortCsproj'
  | 'dotnetFormat'
  | 'ticketReference'
  | 'ticketFromBranch'
  | 'conventionalCommits'
  | 'diffCheck'
  | 'largeFiles'
  | 'secrets'
  | 'protectBranches'
  | 'runTests'
  | 'dependenciesChanged';

export interface HookTemplate {
  /** Identifiant (textes : `hooks.templates.items.<id>`). */
  id: HookTemplateId;
  /** Hook de Git qu'il remplit. */
  hook: string;
  category: HookTemplateCategory;
  script: string;
  /** Réglage `git config` qu'il lit, s'il en a un (montré dans la bibliothèque). */
  config?: string;
}

export const HOOK_TEMPLATES: HookTemplate[] = [
  { id: 'sortUsings', hook: 'pre-commit', category: 'dotnet', script: sortUsings },
  { id: 'sortCsproj', hook: 'pre-commit', category: 'dotnet', script: sortCsproj },
  { id: 'dotnetFormat', hook: 'pre-commit', category: 'dotnet', script: dotnetFormat },
  {
    id: 'ticketReference',
    hook: 'commit-msg',
    category: 'messages',
    script: ticketReference,
    config: 'gitsune.ticketPattern',
  },
  {
    id: 'ticketFromBranch',
    hook: 'prepare-commit-msg',
    category: 'messages',
    script: ticketFromBranch,
  },
  {
    id: 'conventionalCommits',
    hook: 'commit-msg',
    category: 'messages',
    script: conventionalCommits,
  },
  { id: 'diffCheck', hook: 'pre-commit', category: 'quality', script: diffCheck },
  {
    id: 'largeFiles',
    hook: 'pre-commit',
    category: 'quality',
    script: largeFiles,
    config: 'gitsune.maxFileSize',
  },
  { id: 'secrets', hook: 'pre-commit', category: 'quality', script: secrets },
  {
    id: 'protectBranches',
    hook: 'pre-push',
    category: 'push',
    script: protectBranches,
    config: 'gitsune.protectedPushBranches',
  },
  {
    id: 'runTests',
    hook: 'pre-push',
    category: 'push',
    script: runTests,
    config: 'gitsune.testCommand',
  },
  {
    id: 'dependenciesChanged',
    hook: 'post-merge',
    category: 'push',
    script: dependenciesChanged,
  },
];

/** Corps d'un modèle : sans sa ligne `#!` ni le `exit 0` final. */
function body(script: string) {
  return script
    .replace(/^#![^\n]*\n/, '')
    .replace(/\n*exit 0\s*$/, '')
    .trim();
}

/** Le script ne fait encore rien : modèle vide de Gitsune ou fichier vide. */
const isEmpty = (script: string) =>
  !script
    .split('\n')
    .some((line) => line.trim() && !line.trim().startsWith('#') && line.trim() !== 'exit 0');

/**
 * Hook après ajout du modèle `template` à `current` : le modèle tel quel si le hook ne fait
 * encore rien ; sinon ajouté dans un sous-shell (ses `exit` et ses variables restent les
 * siens, un échec arrête le hook), avant le `exit 0` final s'il y en a un.
 */
export function addTemplate(current: string, template: HookTemplate, title: string): string {
  if (isEmpty(current)) return template.script;
  const section = `# --- ${title} (modèle Gitsune) ---\n(\n${body(template.script)}\n) || exit 1\n`;
  const text = current.replace(/\s*$/, '\n');
  const exit = /\nexit 0\n$/.exec(text);
  return exit ? `${text.slice(0, exit.index)}\n\n${section}\nexit 0\n` : `${text}\n${section}`;
}
