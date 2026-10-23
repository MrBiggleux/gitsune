import { GitMerge, TriangleAlert } from 'lucide-react';
import { useT } from '../../i18n';
import { mergeHow } from '../../lib/mergeHow';
import type { RefInfo } from '../../lib/types';
import { isMergedState, useMergedPr, useMergeState } from '../../store/mergeStates';

/**
 * Marque d'une branche locale dont la branche suivie a été supprimée sur le serveur :
 * fusionnée (classique, squash, rebase, ou PR fusionnée) → icône calme, branche
 * supprimable ; sinon → triangle rouge, des commits seraient perdus. Astuce React : ce petit
 * composant porte les abonnements au store (sélecteurs étroits), de sorte que seules les
 * lignes concernées se re-rendent quand un état de fusion arrive.
 */
export function GoneMark({ path, refInfo }: { path: string; refInfo: RefInfo }) {
  const t = useT();
  const cached = useMergeState(path, refInfo.shorthand);
  const pr = useMergedPr(path, refInfo.shorthand);
  const state = cached?.state;
  if (isMergedState(state, pr)) {
    const title = t('repo.sidebar.goneMerged', {
      into: cached?.into ?? '',
      how: mergeHow(t, state, pr),
    });
    return (
      <span className="side-gone merged" title={title} aria-label={title}>
        <GitMerge size={13} strokeWidth={2.2} />
      </span>
    );
  }
  const title = state
    ? t('repo.sidebar.goneUnmerged', {
        upstream: refInfo.upstream ?? '',
        into: cached?.into ?? '',
        count: state.unmergedCommits,
      })
    : t('repo.sidebar.upstreamGone', { upstream: refInfo.upstream ?? '' });
  return (
    <span className="side-gone" title={title} aria-label={title}>
      <TriangleAlert size={13} strokeWidth={2.4} />
    </span>
  );
}
