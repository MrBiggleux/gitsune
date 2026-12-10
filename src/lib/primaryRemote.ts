import { t } from '../i18n';
import { useIssues } from '../store/issues';
import { loadMergedPrs } from '../store/mergeStates';
import { useRepos } from '../store/repos';
import { attempt, notify } from '../store/toasts';
import { accountOf } from './actions';
import { backend } from './backend';

/**
 * Choisit le remote principal d'un dépôt (`null` : règle par défaut, `origin` puis le premier
 * remote hébergé). Pull requests, issues, liens et état de l'hébergeur passent ensuite par
 * lui : ce qui en venait est relu chez le nouvel hébergeur.
 */
export async function setPrimaryRemote(path: string, name: string | null) {
  const ok = await attempt(t('repo.primaryRemote.failed'), async () => {
    await backend.setPrimaryRemote(path, name);
    return true;
  });
  await useRepos.getState().refresh(path);
  if (!ok) return;
  notify.flash(name ? t('repo.primaryRemote.set', { name }) : t('repo.primaryRemote.cleared'));
  // Listes de l'ancien hébergeur oubliées, puis relues en arrière-plan.
  useIssues.getState().forget(path);
  void useIssues.getState().loadOpen(path);
  void accountOf(path).then((id) => useRepos.getState().loadPullRequests(path, id));
  loadMergedPrs(path, true);
}
