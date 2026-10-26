import { GitMerge, TriangleAlert } from 'lucide-react';
import { useT } from '../../i18n';
import { mergeHow } from '../../lib/mergeHow';
import { isMergedState, useMergedPr, useMergeState } from '../../store/mergeStates';

/**
 * Marque d'une branche locale dont la branche suivie a été supprimée sur le serveur :
 * fusionnée (classique, squash, rebase, ou PR fusionnée) → icône calme, branche
 * supprimable ; sinon → triangle rouge, des commits seraient perdus. Astuce React : ce petit
 * composant porte les abonnements au store (sélecteurs étroits), de sorte que seules les
 * lignes concernées se re-rendent quand un état de fusion arrive. Aussi dans l'onglet du
 * dépôt (`tab`), pour la branche courante : l'alerte se voit même en arrière-plan.
 */
export function GoneMark({
  path,
  branch,
  upstream,
  tab = false,
}: {
  path: string;
  branch: string;
  upstream: string | null;
  tab?: boolean;
}) {
  const t = useT();
  const cached = useMergeState(path, branch);
  const pr = useMergedPr(path, branch);
  const className = `side-gone${tab ? ' tab-gone' : ''}`;
  const state = cached?.state;
  if (isMergedState(state, pr)) {
    const title = t('repo.sidebar.goneMerged', {
      into: cached?.into ?? '',
      how: mergeHow(t, state, pr),
    });
    return (
      <span className={`${className} merged`} title={title} aria-label={title}>
        <GitMerge size={13} strokeWidth={2.2} />
      </span>
    );
  }
  const title = state
    ? t('repo.sidebar.goneUnmerged', {
        upstream: upstream ?? '',
        into: cached?.into ?? '',
        count: state.unmergedCommits,
      })
    : t('repo.sidebar.upstreamGone', { upstream: upstream ?? '' });
  return (
    <span className={className} title={title} aria-label={title}>
      <TriangleAlert size={13} strokeWidth={2.4} />
    </span>
  );
}

/**
 * Marque d'une branche distante déjà fusionnée dans la branche principale de son remote
 * (option « Branches distantes fusionnées ») : rien tant qu'elle ne l'est pas. `prBranch` :
 * nom de la branche chez l'hébergeur, pour les branches du remote principal (PR fusionnée).
 */
export function RemoteMergedMark({
  path,
  branch,
  prBranch,
}: {
  path: string;
  branch: string;
  prBranch: string | null;
}) {
  const t = useT();
  const cached = useMergeState(path, branch);
  const pr = useMergedPr(path, prBranch ?? '');
  const merged = prBranch ? pr : undefined;
  if (!isMergedState(cached?.state, merged)) return null;
  const title = t('repo.sidebar.remoteMerged', {
    into: cached?.into ?? '',
    how: mergeHow(t, cached?.state, merged),
  });
  return (
    <span className="side-gone merged" title={title} aria-label={title}>
      <GitMerge size={13} strokeWidth={2.2} />
    </span>
  );
}
