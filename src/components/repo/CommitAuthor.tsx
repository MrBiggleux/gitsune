import { ArrowRight, GitBranch, TriangleAlert } from 'lucide-react';
import { useEffect } from 'react';
import { useT } from '../../i18n';
import { shortId } from '../../lib/format';
import type { HeadInfo } from '../../lib/types';
import { hasOverride, isComplete, useIdentity } from '../../store/identity';
import { useUi } from '../../store/ui';
import { Avatar } from '../ui';

/**
 * Auteur des prochains commits, au-dessus du message : clic pour changer l'identité de ce
 * dépôt. Sans identité, un avertissement discret (le commit échouerait).
 */
export function CommitAuthor({ path }: { path: string }) {
  const t = useT();
  const data = useIdentity((s) => s.repos[path]);

  useEffect(() => {
    void useIdentity.getState().load(path);
  }, [path]);

  if (!data) return null;
  const openSettings = () =>
    useUi.getState().open({ kind: 'repo-settings', path, section: 'identity' });

  if (!isComplete(data.effective)) {
    return (
      <button type="button" className="commit-author missing" onClick={openSettings}>
        <TriangleAlert size={13} />
        <span className="ellipsis">{t('identity.missingShort')}</span>
      </button>
    );
  }

  const { name, email } = data.effective;
  return (
    <button
      type="button"
      className="commit-author"
      title={t('identity.change')}
      onClick={openSettings}
    >
      <Avatar name={name!} email={email!} size={16} />
      <span className="faint">{t('identity.commitAs')}</span>
      <span className="commit-author-name ellipsis">{name}</span>
      <span className="commit-author-email ellipsis">{email}</span>
      {hasOverride(data.local) && (
        <span className="badge accent">{t('identity.source.local')}</span>
      )}
    </button>
  );
}

/** Branches dont un commit direct mérite un coup d'œil (souvent protégées côté hébergeur). */
const MAIN_BRANCHES = new Set(['main', 'master', 'trunk', 'production', 'prod']);

/**
 * Branche qui recevra le prochain commit, sous l'auteur : dernière vérification avant de
 * commiter. HEAD détachée (le commit ne serait sur aucune branche) et branche principale
 * sont signalées.
 */
export function CommitTarget({ head }: { head: HeadInfo }) {
  const t = useT();
  if (head.detached || !head.branch) {
    return (
      <div className="commit-target detached" title={t('repo.wip.target.detachedTitle')}>
        <TriangleAlert size={13} />
        <span className="ellipsis">
          {t('repo.wip.target.detached', { commit: head.commit ? shortId(head.commit) : '' })}
        </span>
      </div>
    );
  }
  const main = MAIN_BRANCHES.has(head.branch);
  return (
    <div
      className={`commit-target${main ? ' main-branch' : ''}`}
      title={main ? t('repo.wip.target.mainTitle') : undefined}
    >
      <GitBranch size={13} />
      <span className="faint">
        {t(head.unborn ? 'repo.wip.target.first' : 'repo.wip.target.on')}
      </span>
      <span className="commit-target-branch ellipsis">{head.branch}</span>
      {head.upstream && (
        <span
          className={`commit-target-upstream ellipsis${head.upstreamGone ? ' gone' : ''}`}
          title={
            head.upstreamGone
              ? t('repo.sidebar.upstreamGone', { upstream: head.upstream })
              : undefined
          }
        >
          {head.upstreamGone ? <TriangleAlert size={11} /> : <ArrowRight size={11} />}
          {head.upstream}
        </span>
      )}
    </div>
  );
}
