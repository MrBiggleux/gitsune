import { repoName, useRecent } from '../store/recent';
import { useRepos } from '../store/repos';
import { attempt } from '../store/toasts';
import { useTabs } from '../store/tabs';
import { backend } from './backend';

/** Ouvre un dépôt dans un onglet (et le note dans les récents s'il s'ouvre). */
export async function openRepo(path: string) {
  const info = await attempt('Ouverture impossible', () => backend.openRepo(path));
  if (!info) return false;
  useRecent.getState().touch(info.path, info.name || repoName(info.path));
  useTabs.getState().open(info.path);
  return true;
}

/** Choisit un dossier et l'ouvre. */
export async function openRepoFolder() {
  const path = await backend.pickFolder('Ouvrir un dépôt Git');
  if (path) await openRepo(path);
}

/** Crée un dépôt vide dans un dossier et l'ouvre. */
export async function initRepo(path: string) {
  const info = await attempt('Création impossible', () => backend.initRepo(path));
  if (!info) return;
  useRecent.getState().touch(info.path, info.name);
  useTabs.getState().open(info.path);
  void useRepos.getState().load(info.path);
}
