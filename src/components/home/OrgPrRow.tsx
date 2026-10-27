import {
  ArrowRight,
  Copy,
  ExternalLink,
  GitPullRequest,
  GitPullRequestDraft,
  MessageSquare,
} from 'lucide-react';
import { memo } from 'react';
import { useLocale, useT, type MessageKey } from '../../i18n';
import { formatTime } from '../../lib/format';
import { openLink } from '../../lib/openLink';
import type { OrgPullRequest, ReviewState } from '../../lib/types';
import { awaitsMe } from '../../store/orgPulls';
import { useSettings } from '../../store/settings';
import { notify } from '../../store/toasts';
import { openMenu } from '../Menu';
import { CheckIcon } from '../repo/CheckIcon';
import { Avatar } from '../ui';

/*
 * Ligne d'une pull request de l'accueil (panneau de l'organisation, « Mon travail ») : à
 * part pour que « Mon travail » ne tire pas tout le panneau, chargé à la demande.
 */

const REVIEW: Record<ReviewState, { key: MessageKey; tone: string }> = {
  approved: { key: 'repo.prs.review.approved', tone: 'ok' },
  'changes-requested': { key: 'repo.prs.review.changesRequested', tone: 'error' },
  'review-required': { key: 'repo.prs.review.required', tone: 'warn' },
  commented: { key: 'repo.prs.review.commented', tone: 'info' },
  none: { key: 'repo.prs.review.none', tone: '' },
};

/** Ligne d'une PR (astuce React : `memo`, seules les lignes changées se redessinent). */
export const OrgPrRow = memo(function OrgPrRow({
  pr,
  mine,
  viewer,
  onOpen,
}: {
  pr: OrgPullRequest;
  mine: boolean;
  viewer: string;
  /** Ouverture (par défaut : dans le navigateur) : relecture dans Gitsune. */
  onOpen?: (pr: OrgPullRequest) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const relative = useSettings((s) => s.relativeDates);
  const review = REVIEW[pr.review];
  const forMe = awaitsMe(pr, viewer);
  const copy = (text: string) => {
    void navigator.clipboard.writeText(text);
    notify.flash(t('repo.menus.copied'));
  };
  return (
    <button
      type="button"
      className={`org-pr${pr.draft ? ' draft' : ''}${forMe ? ' for-me' : ''}`}
      title={onOpen ? t('home.review.reviewHint') : t('repo.prs.openInBrowser')}
      onClick={() => (onOpen ? onOpen(pr) : void openLink(pr.url))}
      onContextMenu={(e) =>
        openMenu(e, [
          `#${pr.repo} #${pr.number}`,
          onOpen && {
            label: t('home.review.inGitsune'),
            icon: <GitPullRequest size={15} />,
            onClick: () => onOpen(pr),
          },
          {
            label: t('repo.prs.openInBrowser'),
            icon: <ExternalLink size={15} />,
            onClick: () => void openLink(pr.url),
          },
          {
            label: t('repo.menus.copyLink'),
            icon: <Copy size={15} />,
            onClick: () => copy(pr.url),
          },
          { label: t('repo.menus.copyBranch'), onClick: () => copy(pr.sourceBranch) },
        ])
      }
    >
      <span className={`pr-state ${pr.draft ? 'draft' : 'open'}`}>
        {pr.draft ? <GitPullRequestDraft size={16} /> : <GitPullRequest size={16} />}
      </span>
      <span className="org-pr-text">
        <span className="org-pr-title">
          <span className="badge mono org-pr-repo">{pr.repo}</span>
          <span className="ellipsis">{pr.title}</span>
          <span className="faint">#{pr.number}</span>
          {pr.draft && <span className="badge">{t('repo.prs.draft')}</span>}
          {mine && <span className="badge info">{t('home.orgPrs.mineBadge')}</span>}
        </span>
        <span className="org-pr-meta faint">
          <Avatar name={pr.author} url={pr.authorAvatar} size={14} />
          <span>{pr.author}</span>
          <span className="mono ellipsis">
            {pr.sourceBranch} <ArrowRight size={10} /> {pr.targetBranch}
          </span>
          <span>{t('repo.prs.updated', { when: formatTime(pr.updatedAt, relative) })}</span>
        </span>
      </span>
      <span className="org-pr-badges">
        {forMe ? (
          <span className="badge warn">{t('home.orgPrs.awaitsYou')}</span>
        ) : (
          review.tone && <span className={`badge ${review.tone}`}>{t(review.key)}</span>
        )}
        <span className="org-pr-check" title={t(`repo.prs.checks.${pr.checks}` as MessageKey)}>
          <CheckIcon state={pr.checks} size={13} />
        </span>
        {pr.comments > 0 && (
          <span className="badge" title={t('repo.prs.comments')}>
            <MessageSquare size={11} /> {pr.comments.toLocaleString(locale)}
          </span>
        )}
        {pr.additions !== null && (
          <span className="file-stats">
            <span className="add">+{pr.additions.toLocaleString(locale)}</span>
            <span className="del">−{(pr.deletions ?? 0).toLocaleString(locale)}</span>
          </span>
        )}
      </span>
    </button>
  );
});
