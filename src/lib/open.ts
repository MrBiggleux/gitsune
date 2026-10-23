import { t } from '../i18n';
import { repoName, useRecent } from '../store/recent';
import { useRepos } from '../store/repos';
import { useSettings } from '../store/settings';
import { attempt } from '../store/toasts';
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
