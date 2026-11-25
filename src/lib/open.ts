import { t } from '../i18n';
import { isEngineError } from '../i18n/errors';
import { repoName, useRecent } from '../store/recent';
import { useRepos, type CenterView } from '../store/repos';
import { useSettings } from '../store/settings';
import { attempt, notify } from '../store/toasts';
import { confirm } from '../store/ui';
import { useTabs } from '../store/tabs';
import { rescanWorkspacesOf } from '../store/workspaces';
import { backend } from './backend';
import { ensureTerminal } from './programs';

/**
 * Ouvre un dépôt dans un onglet (et le note dans les récents s'il s'ouvre). Seule la
 * lecture légère du dépôt (racine, HEAD, remotes) est attendue avant l'onglet : compter les
 * fichiers modifiés parcourt toute la copie de travail (des secondes sur un très gros
 * dépôt, sans rien à l'écran) ; l'onglet charge ensuite le reste en montrant sa progression.
 */
export async function openRepo(path: string) {
  return (await openRepoPath(path)) !== null;
}

/**
 * Comme `openRepo`, mais renvoie la racine du dépôt ouvert (`null` en cas d'échec). Un
 * dépôt qui n'avait pas d'onglet s'affiche sur son README, s'il en a un (réglage « Afficher
 * le README à l'ouverture d'un dépôt ») ; `readme: false` quand une autre vue est demandée.
 */
export async function openRepoPath(
  path: string,
  { readme = true }: { readme?: boolean } = {},
): Promise<string | null> {
  const info = await attempt(t('app.open.failed'), () => backend.openRepo(path, { counts: false }));
  if (!info) return null;
  useRecent.getState().touch(info.path, info.name || repoName(info.path));
  const fresh = !useTabs.getState().tabs.some((tab) => tab.path === info.path);
  useTabs.getState().open(info.path);
  if (fresh && readme) void showReadme(info.path);
  return info.path;
}

/**
 * README d'un dépôt qui vient d'avoir son onglet, s'il en a un et que le réglage le demande :
 * posé quand le dépôt apparaît dans le store, sauf si l'on est déjà passé à une autre vue.
 */
async function showReadme(root: string) {
  if (!useSettings.getState().readmeOnOpen) return;
  const found = await backend.readme(root).then(
    (readme) => !!readme,
    () => false,
  );
  if (found) whenLoaded(root, { kind: 'readme', file: null }, true);
}

/**
 * Pose la vue `view` du dépôt `root` dès qu'il est dans le store (son chargement la garde) ;
 * `ifGraph` : seulement s'il montre encore le graphe (rien de choisi entre-temps).
 */
function whenLoaded(root: string, view: CenterView, ifGraph = false) {
  const apply = () => {
    const repo = useRepos.getState().repos[root];
    if (!repo) return false;
    if (!ifGraph || repo.view.kind === 'graph') useRepos.getState().setView(root, view);
    return true;
  };
  if (apply()) return;
  const stop = useRepos.subscribe(() => {
    if (apply()) stop();
  });
  setTimeout(stop, 15_000);
}

/**
 * Ouvre un dépôt dans un onglet, directement sur une vue (relecture d'une PR, README après
 * un clonage…) : la vue est posée dès que le dépôt apparaît dans le store (son chargement la
 * conserve). Le dépôt y est rangé sous sa racine telle que le moteur la lit, pas sous le
 * chemin demandé : sous Windows, un clonage rend `D:\dev\app`, l'onglet s'ouvre sur
 * `D:/dev/app`.
 */
export async function openRepoView(path: string, view: CenterView) {
  const root = await openRepoPath(path, { readme: false });
  if (root) whenLoaded(root, view);
}

/**
 * Ouvre un dépôt (un worktree de l'assistant…) sur ses modifications en cours : graphe au
 * centre, indexation et zone de commit dans le panneau des détails.
 */
export async function openRepoChanges(path: string) {
  const root = await openRepoPath(path, { readme: false });
  if (!root) return null;
  const apply = () => {
    const repos = useRepos.getState();
    if (!repos.repos[root]?.info) return false;
    repos.setView(root, { kind: 'graph' });
    repos.select(root, { kind: 'wip' });
    return true;
  };
  if (!apply()) {
    const stop = useRepos.subscribe(() => {
      if (apply()) stop();
    });
    setTimeout(stop, 15_000);
  }
  return root;
}

/**
 * Ouvre un terminal dans le dossier du dépôt (élevé sous Windows si `admin`) : le profil
 * `profile` (`''` : terminal par défaut), sinon celui choisi dans les Réglages.
 */
export async function openTerminal(path: string, admin = false, profile?: string) {
  const chosen = profile ?? useSettings.getState().terminalProfile;
  if (chosen) {
    await attempt(t('repo.toolbar.terminalFailed'), () =>
      backend.openTerminal(path, admin, chosen),
    );
    return;
  }
  // Commande des Réglages approuvée d'abord (confirmation du système si elle a changé).
  const command = useSettings.getState().terminalCommand;
  const approved = await attempt(t('repo.toolbar.terminalFailed'), () => ensureTerminal(command));
  if (approved === false) {
    notify.error(t('repo.toolbar.terminalFailed'), {
      code: 'programNotApproved',
      subject: command.trim(),
    });
    return;
  }
  if (approved)
    await attempt(t('repo.toolbar.terminalFailed'), () => backend.openTerminal(path, admin, null));
}

/**
 * Ouvre un fichier ou un dossier avec le système. Un programme (fichier exécutable,
 * script, raccourci) n'est jamais lancé : Gitsune propose de le montrer dans son dossier.
 */
export async function openInSystem(path: string) {
  try {
    await backend.openPath(path);
  } catch (error) {
    if (isEngineError(error) && error.code === 'executableFile') {
      confirm({
        title: t('app.open.executableTitle'),
        message: t('app.open.executableMessage', { path }),
        confirm: t('app.open.reveal'),
        onConfirm: () =>
          attempt(t('app.open.openFailed'), () => backend.revealPath(path)).then(() => undefined),
      });
    } else notify.error(t('app.open.openFailed'), error);
  }
}

/** Choisit un dossier et l'ouvre. */
export async function openRepoFolder() {
  const path = await backend.pickFolder(t('app.open.pickTitle'));
  if (path) await openRepo(path);
}

/** Crée un dépôt vide dans un dossier et l'ouvre. */
export async function initRepo(path: string) {
  const info = await attempt(t('app.open.createFailed'), () => backend.initRepo(path));
  if (!info) return;
  useRecent.getState().touch(info.path, info.name);
  useTabs.getState().open(info.path);
  void useRepos.getState().load(info.path);
  rescanWorkspacesOf(info.path);
}

/**
 * Dossiers glissés sur la fenêtre : un onglet par dépôt (un sous-dossier ou un fichier ouvre
 * le dépôt qui le contient), dans l'ordre du dépôt. Les dossiers qui ne sont pas des dépôts
 * sont proposés ensemble à la création (« Créer un dépôt ici ? »).
 */
export async function openDropped(paths: string[]) {
  // Lectures en parallèle (légères : sans compter les fichiers modifiés), onglets dans l'ordre.
  const results = await Promise.allSettled(
    paths.map((path) => backend.openRepo(path, { counts: false })),
  );
  const notRepos: string[] = [];
  results.forEach((result, i) => {
    if (result.status === 'fulfilled') {
      const info = result.value;
      useRecent.getState().touch(info.path, info.name || repoName(info.path));
      const fresh = !useTabs.getState().tabs.some((tab) => tab.path === info.path);
      useTabs.getState().open(info.path);
      if (fresh) void showReadme(info.path);
    } else if (isEngineError(result.reason) && result.reason.code === 'notARepo') {
      notRepos.push(paths[i]);
    } else {
      notify.error(t('app.open.failed'), result.reason);
    }
  });
  if (!notRepos.length) return;
  confirm({
    title: t('app.drop.initTitle', { count: notRepos.length }),
    message: t('app.drop.initMessage', {
      count: notRepos.length,
      folders: notRepos.map((p) => `« ${p} »`).join(', '),
    }),
    confirm: t('app.drop.init'),
    onConfirm: async () => {
      for (const path of notRepos) await initRepo(path);
    },
  });
}
