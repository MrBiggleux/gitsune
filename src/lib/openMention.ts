/**
 * Ouverture d'une issue ou d'une PR citée dans un commit (pastille, lien d'un message) :
 * dans Gitsune quand c'est une issue ou PR du dépôt, sinon dans le navigateur.
 */
import { mentionFromUrl } from './commitRefs';
import { localNumber, mentionUrl } from './issueMentions';
import { openLink } from './openLink';
import type { HostedRepo, IssueMention, IssueTitle } from './types';
import { useIssues } from '../store/issues';
import { useIssueTitles } from '../store/issueTitles';
import { useRepos } from '../store/repos';

/** Ouvre la mention : vue Issues (ou pull requests) du dépôt, sinon la page web. */
export function openMention(
  path: string,
  mention: IssueMention,
  hosted: HostedRepo | null,
  local: number | null,
  title: IssueTitle | null | undefined,
) {
  if (local !== null && title?.pullRequest) {
    // Une PR fusionnée ou fermée n'est pas dans la liste par défaut (PR ouvertes) : on
    // bascule le filtre, et la vue fait défiler jusqu'à la carte puis la met en évidence.
    const repos = useRepos.getState();
    const prFilter = title.state === 'open' ? 'open' : 'closed';
    const current = repos.repos[path]?.prFilter;
    repos.patch(path, {
      prFocus: { number: local, url: title.url },
      prFilter,
      ...(current !== prFilter && prFilter !== 'open' ? { otherPrs: null } : {}),
    });
    repos.setView(path, { kind: 'prs' });
  } else if (local !== null && title !== null) {
    const issues = useIssues.getState();
    issues.patch(path, { tab: 'issues' });
    issues.select(path, local);
    useRepos.getState().setView(path, { kind: 'issues' });
  } else {
    void openLink(title?.url ?? mentionUrl(mention, hosted));
  }
}

/**
 * Clic sur un lien d'un message (graphe, détail) : une issue ou PR du dépôt dont on connaît
 * le titre s'ouvre dans Gitsune, comme sa pastille ; le reste dans le navigateur.
 */
export function openIssueHref(path: string, href: string, hosted: HostedRepo | null) {
  const mention = mentionFromUrl(href, hosted);
  const local = mention ? localNumber(mention, hosted) : null;
  const title = local === null ? undefined : useIssueTitles.getState().known[path]?.[local];
  if (mention && title) openMention(path, mention, hosted, local, title);
  else void openLink(href);
}
