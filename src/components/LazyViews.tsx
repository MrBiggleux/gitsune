/**
 * Composants chargés à la demande (voir `lib/lazyViews.ts`).
 *
 * Astuce React : `lazy(() => import(...))` crée un composant dont le code n'est téléchargé
 * qu'au premier rendu ; pendant ce temps, le `<Suspense>` le plus proche affiche son
 * `fallback`. `lazy` attend un export par défaut : on le recrée depuis l'export nommé.
 */
import { lazy } from 'react';
import { loaders } from '../lib/lazyViews';

export const ConflictView = lazy(() =>
  loaders.conflicts().then((m) => ({ default: m.ConflictView })),
);
export const PullRequests = lazy(() =>
  loaders.pullRequests().then((m) => ({ default: m.PullRequests })),
);
export const IssuesView = lazy(() => loaders.issues().then((m) => ({ default: m.IssuesView })));
export const RepoStatsView = lazy(() =>
  loaders.stats().then((m) => ({ default: m.RepoStatsView })),
);
export const AccountsDialog = lazy(() =>
  loaders.accounts().then((m) => ({ default: m.AccountsDialog })),
);
export const SettingsDialog = lazy(() =>
  loaders.settings().then((m) => ({ default: m.SettingsDialog })),
);
export const CloneDialog = lazy(() => loaders.clone().then((m) => ({ default: m.CloneDialog })));
export const FlowDialog = lazy(() => loaders.flow().then((m) => ({ default: m.FlowDialog })));
export const RepoSettingsDialog = lazy(() =>
  loaders.repoSettings().then((m) => ({ default: m.RepoSettingsDialog })),
);
export const GitignoreDialog = lazy(() =>
  loaders.gitignore().then((m) => ({ default: m.GitignoreDialog })),
);
export const LfsDialog = lazy(() => loaders.lfs().then((m) => ({ default: m.LfsDialog })));
export const SubmoduleDialog = lazy(() =>
  loaders.submodule().then((m) => ({ default: m.SubmoduleDialog })),
);
export const NewIssueDialog = lazy(() =>
  loaders.newIssue().then((m) => ({ default: m.NewIssueDialog })),
);
export const LabelDialog = lazy(() => loaders.label().then((m) => ({ default: m.LabelDialog })));
