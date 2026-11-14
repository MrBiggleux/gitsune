import { ArrowRight, GitBranch, Lock, TriangleAlert } from 'lucide-react';
import { memo, useEffect } from 'react';
import { useT } from '../../i18n';
import { shortId } from '../../lib/format';
import type { HeadInfo } from '../../lib/types';
import { hasOverride, isComplete, useIdentity } from '../../store/identity';
import { useProtected, useProtectedPatterns } from '../../store/repoSettings';
import { useUi } from '../../store/ui';
import { Avatar } from '../ui';

/**
 * Auteur des prochains commits, au-dessus du message : clic pour changer l'identité de ce
 * dépôt. Sans identité, un avertissement discret (le commit échouerait).
 */
// Astuce React : `memo` (même `path`, même rendu) évite de redessiner l'auteur à chaque
// lettre tapée dans le message, juste en dessous.
export const CommitAuthor = memo(function CommitAuthor({ path }: { path: string }) {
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
});

/**
 * Sans branches protégées dans les paramètres du dépôt : celles dont un commit direct mérite
 * quand même un coup d'œil (souvent protégées côté hébergeur).
 */
const USUAL_PROTECTED = new Set(['main', 'master', 'trunk', 'production', 'prod']);

/**
 * Branche qui recevra le prochain commit, sous l'auteur : dernière vérification avant de
 * commiter. HEAD détachée (le commit ne serait sur aucune branche) et branche protégée
 * (paramètres du dépôt, sinon les noms usuels) sont signalées.
 */
export const CommitTarget = memo(function CommitTarget({
  head,
  path,
}: {
  head: HeadInfo;
  path: string;
}) {
  const t = useT();
  const configured = useProtectedPatterns(path);
  const isProtected = useProtected(path, head.branch ? `refs/heads/${head.branch}` : null);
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
  const configuredOnes = !!configured?.length;
  const main = configuredOnes ? isProtected : USUAL_PROTECTED.has(head.branch);
  return (
    <div
      className={`commit-target${main ? ' main-branch' : ''}`}
      title={
        main
          ? t(configuredOnes ? 'repo.wip.target.protectedTitle' : 'repo.wip.target.mainTitle')
          : undefined
      }
    >
      {main && configuredOnes ? <Lock size={13} /> : <GitBranch size={13} />}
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
});
