/**
 * Vues et dialogues lourds, chargés à la demande (`React.lazy`, voir
 * `components/LazyViews.tsx`) : ils ne pèsent plus sur le démarrage. Une fois l'interface
 * affichée, on les précharge pendant les temps morts pour qu'ils s'ouvrent sans attente.
 */
import { loadHighlighter } from './highlight/lazy';

export const loaders = {
  conflicts: () => import('../components/repo/ConflictView'),
  pullRequests: () => import('../components/repo/PullRequests'),
  prReview: () => import('../components/repo/review/PrReview'),
  issues: () => import('../components/repo/Issues'),
  security: () => import('../components/repo/SecurityView'),
  stats: () => import('../components/repo/RepoStatsView'),
  agents: () => import('../components/repo/AgentsView'),
  fileHistory: () => import('../components/repo/FileHistory'),
  compare: () => import('../components/repo/CompareView'),
  readme: () => import('../components/repo/ReadmeView'),
  explorer: () => import('../components/repo/ExplorerView'),
  assistant: () => import('../components/repo/AssistantPanel'),
  orgPrs: () => import('../components/home/OrgPullRequests'),
  myWork: () => import('../components/home/MyWork'),
  deployments: () => import('../components/home/Deployments'),
  accounts: () => import('../components/dialogs/AccountsDialog'),
  settings: () => import('../components/dialogs/SettingsDialog'),
  clone: () => import('../components/dialogs/CloneDialog'),
  repoSettings: () => import('../components/dialogs/RepoSettingsDialog'),
  gitignore: () => import('../components/dialogs/GitignoreDialog'),
  submodule: () => import('../components/dialogs/SubmoduleDialog'),
  newIssue: () => import('../components/dialogs/NewIssueDialog'),
  label: () => import('../components/dialogs/LabelDialog'),
  interactiveRebase: () => import('../components/dialogs/InteractiveRebaseDialog'),
  help: () => import('../components/help/HelpDialog'),
  hookEditor: () => import('../components/dialogs/HookEditor'),
  aiAnswers: () => import('../components/dialogs/AiAnswerDialogs'),
};

/** Précharge tout, un module à la fois, quand le navigateur n'a rien d'autre à faire. */
export function preloadLazyViews() {
  const queue: (() => Promise<unknown>)[] = [loadHighlighter, ...Object.values(loaders)];
  const idle = (work: () => void) =>
    'requestIdleCallback' in window
      ? window.requestIdleCallback(work, { timeout: 3000 })
      : setTimeout(work, 200);
  const next = () => {
    const load = queue.shift();
    if (load)
      idle(
        () =>
          void load()
            .catch(() => undefined)
            .finally(next),
      );
  };
  // Laisse d'abord le premier affichage (et le premier dépôt) se terminer.
  setTimeout(next, 1500);
}
