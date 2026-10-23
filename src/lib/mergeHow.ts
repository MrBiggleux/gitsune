/**
 * Texte « comment elle a été fusionnée » : par fusion, squash ou rebase, commit du squash
 * et pull request de l'hébergeur quand on les connaît (« par squash, commit abc1234, PR #41 »).
 */
import type { Translate } from '../i18n';
import type { MergeState } from './types';

export function mergeHow(
  t: Translate,
  state: MergeState | undefined,
  pr: { number: number } | undefined,
) {
  const parts: string[] = [];
  if (state && state.status !== 'not-merged') {
    parts.push(t(`repo.merged.by.${state.status}`));
    if (state.matchingCommit)
      parts.push(t('repo.merged.commit', { id: state.matchingCommit.slice(0, 7) }));
  } else if (pr) {
    parts.push(t('repo.merged.byPr'));
  }
  if (pr) parts.push(t('repo.merged.pr', { number: pr.number }));
  return parts.join(', ');
}
