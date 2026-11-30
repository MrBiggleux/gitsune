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
export const PrReview = lazy(() => loaders.prReview().then((m) => ({ default: m.PrReview })));
export const IssuesView = lazy(() => loaders.issues().then((m) => ({ default: m.IssuesView })));
export const SecurityView = lazy(() =>
  loaders.security().then((m) => ({ default: m.SecurityView })),
);
export const RepoStatsView = lazy(() =>
  loaders.stats().then((m) => ({ default: m.RepoStatsView })),
);
export const AgentsView = lazy(() => loaders.agents().then((m) => ({ default: m.AgentsView })));
export const BlameView = lazy(() => loaders.fileHistory().then((m) => ({ default: m.BlameView })));
export const CompareView = lazy(() => loaders.compare().then((m) => ({ default: m.CompareView })));
export const ReadmeView = lazy(() => loaders.readme().then((m) => ({ default: m.ReadmeView })));
export const ExplorerView = lazy(() =>
  loaders.explorer().then((m) => ({ default: m.ExplorerView })),
);
export const AssistantPanel = lazy(() =>
  loaders.assistant().then((m) => ({ default: m.AssistantPanel })),
);
export const FileHistoryView = lazy(() =>
  loaders.fileHistory().then((m) => ({ default: m.FileHistoryView })),
);
export const OrgPullRequests = lazy(() =>
  loaders.orgPrs().then((m) => ({ default: m.OrgPullRequests })),
);
export const MyWork = lazy(() => loaders.myWork().then((m) => ({ default: m.MyWork })));
export const Deployments = lazy(() =>
  loaders.deployments().then((m) => ({ default: m.Deployments })),
);
export const SettingsDialog = lazy(() =>
  loaders.settings().then((m) => ({ default: m.SettingsDialog })),
);
export const CloneDialog = lazy(() => loaders.clone().then((m) => ({ default: m.CloneDialog })));
export const RepoSettingsDialog = lazy(() =>
  loaders.repoSettings().then((m) => ({ default: m.RepoSettingsDialog })),
);
export const GitignoreDialog = lazy(() =>
  loaders.gitignore().then((m) => ({ default: m.GitignoreDialog })),
);
export const SubmoduleDialog = lazy(() =>
  loaders.submodule().then((m) => ({ default: m.SubmoduleDialog })),
);
export const AiReviewDialog = lazy(() =>
  loaders.aiAnswers().then((m) => ({ default: m.AiReviewDialog })),
);
export const AiBranchDialog = lazy(() =>
  loaders.aiAnswers().then((m) => ({ default: m.AiBranchDialog })),
);
export const NewIssueDialog = lazy(() =>
  loaders.newIssue().then((m) => ({ default: m.NewIssueDialog })),
);
export const LabelDialog = lazy(() => loaders.label().then((m) => ({ default: m.LabelDialog })));
export const InteractiveRebaseDialog = lazy(() =>
  loaders.interactiveRebase().then((m) => ({ default: m.InteractiveRebaseDialog })),
);
export const HelpDialog = lazy(() => loaders.help().then((m) => ({ default: m.HelpDialog })));
export const HookEditor = lazy(() => loaders.hookEditor().then((m) => ({ default: m.HookEditor })));
