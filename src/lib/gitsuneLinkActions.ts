import { t } from '../i18n';
import { commitDrafts, useCommitPrefill } from '../store/commitPrefill';
import { openMyWork } from '../store/myWork';
import { useRepos, type RepoData } from '../store/repos';
import { useTabs } from '../store/tabs';
import { notify } from '../store/toasts';
import { confirm, useUi } from '../store/ui';
import { useRecent } from '../store/recent';
import { useWorkspaces, workspaceRepos } from '../store/workspaces';
import { git } from './actions';
import {
  isNetworkPath,
  sameRepoPath,
  type GitsuneCommand,
  type GitsuneLink,
  type GitsuneLinkError,
} from './gitsuneLinks';
import { openRepoFolder, openRepoPath } from './open';

/** Attente maximale du premier chargement d'un dépôt ouvert par un lien. */
const READY_TIMEOUT = 30_000;

/**
 * Appelle `run` dès que le dépôt est chargé (branches et HEAD lus) : tout de suite s'il
 * l'est déjà, sinon au premier état chargé du store (abandon après 30 s).
 */
function whenLoaded(root: string, run: (repo: RepoData) => void) {
  const ready = () => {
    const repo = useRepos.getState().repos[root];
    if (!repo || repo.loading || !repo.info) return false;
    run(repo);
    return true;
  };
  if (ready()) return;
  const stop = useRepos.subscribe(() => {
    if (ready()) stop();
  });
  setTimeout(stop, READY_TIMEOUT);
}

/** Lien au paramètre refusé : notification, rien d'autre. */
export function reportInvalidLink(error: GitsuneLinkError) {
  notify.error(t('links.deep.invalidTitle'), t(`links.deep.invalid.${error}`));
}

/**
 * Dépôt que Gitsune connaît déjà : ouvert dans un onglet, dans les récents ou trouvé dans un
 * espace de travail. Un lien l'ouvre sans rien demander (Jump List, autres applications).
 */
export function isKnownRepo(path: string): boolean {
  const same = (other: string) => sameRepoPath(other, path);
  return (
    useTabs.getState().tabs.some((tab) => same(tab.path)) ||
    useRecent.getState().repos.some((r) => same(r.path)) ||
    workspaceRepos(useWorkspaces.getState()).some((r) => same(r.path))
  );
}

/**
 * Exécute un lien `gitsune://` déjà validé (`parseGitsuneLink`). Le dépôt doit exister
 * localement (sinon `openRepo` échoue et le dit) ; une branche se crée ou s'extrait après
 * confirmation, et un message de commit n'est que prérempli : jamais de commit d'office.
 *
 * Un dépôt que Gitsune ne connaît pas ne s'ouvre qu'après confirmation : un lien vient de
 * n'importe quelle page web, et ouvrir un dépôt lit sa configuration et lance ses hooks (à la
 * première récupération automatique). Un dossier réseau inconnu est refusé : l'ouvrir ferait
 * s'authentifier Windows auprès du serveur nommé par le lien.
 */
export async function runGitsuneLink(link: GitsuneLink) {
  if (link.action === 'workspace') return revealWorkspace(link.path);
  if (link.action === 'command') return runCommand(link.command);
  if (isKnownRepo(link.repo)) return runRepoLink(link);
  if (isNetworkPath(link.repo)) return reportInvalidLink('network');
  confirm({
    title: t('links.deep.openTitle'),
    message: t('links.deep.openMessage', { path: link.repo }),
    confirm: t('links.deep.open'),
    onConfirm: () => runRepoLink(link),
  });
}

/** Lien vers un dépôt (connu, ou dont l'ouverture vient d'être confirmée). */
async function runRepoLink(link: Exclude<GitsuneLink, { action: 'workspace' | 'command' }>) {
  const root = await openRepoPath(link.repo);
  if (!root) return;
  const repos = useRepos.getState();
  switch (link.action) {
    case 'open':
      return;
    case 'history':
      whenLoaded(root, () => repos.setView(root, { kind: 'history', file: link.path }));
      return;
    case 'blame':
      whenLoaded(root, () =>
        repos.setView(root, { kind: 'blame', file: link.path, rev: null, line: link.line }),
      );
      return;
    case 'commit':
      whenLoaded(root, () => {
        repos.setView(root, { kind: 'graph' });
        repos.select(root, { kind: 'commit', id: link.sha });
      });
      return;
    case 'branch':
      whenLoaded(root, (repo) => branch(root, repo, link.name, link.create));
      return;
    case 'commit-message':
      whenLoaded(root, () => prefillMessage(root, link.message));
      return;
  }
}

/**
 * Branche demandée par un lien : déjà courante, rien ; existante, extraction confirmée ;
 * absente, dialogue de création prérempli (si `create`), sinon une erreur.
 */
function branch(root: string, repo: RepoData, name: string, create: boolean) {
  const head = repo.info!.head;
  if (head.branch === name) {
    notify.success(t('links.deep.branchCurrent', { name }), undefined, { path: root });
    return;
  }
  const local = repo.refs.some((r) => r.kind === 'local' && r.shorthand === name);
  const remote = repo.refs.some((r) => r.kind === 'remote' && r.shorthand.endsWith(`/${name}`));
  if (local || (remote && !create)) {
    confirm({
      title: t('links.deep.switchTitle', { name }),
      message: t('links.deep.switchMessage', { name }),
      confirm: t('links.deep.switch'),
      onConfirm: () => git.checkout(root, name).then(() => undefined),
    });
    return;
  }
  if (!create) {
    notify.error(t('links.deep.branchMissing', { name }), undefined, { path: root });
    return;
  }
  // Le dialogue de création est la confirmation : nom modifiable, rien n'est créé avant.
  useUi.getState().open({
    kind: 'branch',
    path: root,
    from: head.commit ?? 'HEAD',
    fromLabel: head.branch ?? head.commit?.slice(0, 7) ?? 'HEAD',
    name,
  });
}

/**
 * Message de commit proposé par un lien : il remplace un brouillon vide, sinon après
 * confirmation. La zone de commit (copie de travail) est montrée ; rien n'est commité.
 */
function prefillMessage(root: string, message: string) {
  const apply = () => {
    const repos = useRepos.getState();
    repos.setView(root, { kind: 'graph' });
    repos.select(root, { kind: 'wip' });
    useCommitPrefill.getState().set(root, message);
  };
  const draft = commitDrafts.get(root);
  const current = draft ? `${draft.summary}\n\n${draft.body}`.trim() : '';
  if (!current || current === message) return apply();
  confirm({
    title: t('links.deep.replaceTitle'),
    message: t('links.deep.replaceMessage', { message: current.split('\n')[0] }),
    confirm: t('links.deep.replace'),
    onConfirm: apply,
  });
}

/** Espace de travail demandé par un lien (Jump List) : montré sur l'accueil, déplié. */
function revealWorkspace(path: string) {
  if (!useWorkspaces.getState().reveal(path)) {
    notify.error(t('links.deep.workspaceMissing'), path);
    return;
  }
  useTabs.getState().activate(null);
}

/** Commande demandée par un lien (tâches de la Jump List) : un dialogue ou une vue. */
async function runCommand(command: GitsuneCommand) {
  switch (command) {
    case 'open-folder':
      return openRepoFolder();
    case 'clone':
      return useUi.getState().open({ kind: 'clone' });
    case 'init':
      return useUi.getState().open({ kind: 'init' });
    case 'my-work':
      useTabs.getState().activate(null);
      return openMyWork();
  }
}
