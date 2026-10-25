import { t } from '../i18n';
import { isEngineError } from '../i18n/errors';
import { repoName, useRecent } from '../store/recent';
import { useRepos } from '../store/repos';
import { useSettings } from '../store/settings';
import { attempt, notify } from '../store/toasts';
import { confirm } from '../store/ui';
import { useTabs } from '../store/tabs';
import { backend } from './backend';

/**
 * Ouvre un dépôt dans un onglet (et le note dans les récents s'il s'ouvre). Seule la
 * lecture légère du dépôt (racine, HEAD, remotes) est attendue avant l'onglet : compter les
 * fichiers modifiés parcourt toute la copie de travail (des secondes sur un très gros
 * dépôt, sans rien à l'écran) ; l'onglet charge ensuite le reste en montrant sa progression.
 */
export async function openRepo(path: string) {
  const info = await attempt(t('app.open.failed'), () => backend.openRepo(path, { counts: false }));
  if (!info) return false;
  useRecent.getState().touch(info.path, info.name || repoName(info.path));
  useTabs.getState().open(info.path);
  return true;
}

/** Ouvre un terminal dans le dossier du dépôt (élevé sous Windows si `admin`). */
export async function openTerminal(path: string, admin = false) {
  const command = useSettings.getState().terminalCommand;
  await attempt(t('repo.toolbar.terminalFailed'), () => backend.openTerminal(path, admin, command));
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
      useTabs.getState().open(info.path);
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
