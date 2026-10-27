import { mainRemote } from '../lib/actions';
import { accountFor, useAccounts } from '../store/accounts';
import { useRepos } from '../store/repos';

/**
 * Remote principal du dépôt (celui des pull requests et des issues) et son compte, suivis :
 * le composant se redessine quand les comptes se chargent ou qu'un choix change.
 */
export function useRepoAccount(path: string) {
  const remote = useRepos((s) => mainRemote(s.repos[path]?.info?.remotes ?? []));
  // Abonnements seuls : `accountFor` lit l'état à jour ci-dessous.
  useAccounts((s) => s.accounts);
  useAccounts((s) => s.repoAccounts[path]);
  useAccounts((s) => s.remoteAccounts[path]);
  return { remote: remote ?? null, accountId: accountFor(path, remote ?? null) };
}
