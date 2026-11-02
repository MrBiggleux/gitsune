import { Copy, ExternalLink, Link2, Ticket, TriangleAlert } from 'lucide-react';
import { memo, useMemo } from 'react';
import { useT } from '../../i18n';
import { atlassianDate } from '@bestiaire/connectors';
import { relativeTime } from '../../lib/format';
import { jiraTone } from '../../lib/jira';
import { openLink } from '../../lib/openLink';
import type { JiraIssue } from '../../lib/types';
import { useJira } from '../../store/jira';
import { mineSites, useJiraIssues } from '../../store/jiraIssues';
import { notify } from '../../store/toasts';
import { openMenu } from '../Menu';
import { Spinner } from '../ui';
import { JiraIcon } from '../repo/JiraMentions';

/**
 * « Mon travail » › tickets Jira assignés et pas encore terminés, de chaque site connecté
 * (Réglages › Liens et tickets). Rien n'est affiché sans site utilisable.
 */
export function MyJiraIssues() {
  const t = useT();
  const allSites = useJira((s) => s.sites);
  const sites = useMemo(() => mineSites(allSites), [allSites]);
  const mine = useJiraIssues((s) => s.mine);
  const busy = useJiraIssues((s) => s.mineBusy);
  if (!sites.length) return null;
  const total = sites.reduce((n, site) => n + (mine[site.id]?.issues.length ?? 0), 0);
  const loaded = sites.some((site) => mine[site.id]);
  return (
    <>
      <h3>
        <Ticket size={15} /> {t('jira.mine')}
        <span className="side-count">{total}</span>
        {busy && <Spinner size={12} />}
      </h3>
      {sites.map((site) => {
        const entry = mine[site.id];
        return (
          <div key={site.id} className="my-jira-site">
            {sites.length > 1 && (
              <div className="my-jira-site-name faint">{site.name || site.baseUrl}</div>
            )}
            {entry?.error && (
              <p className="my-work-error">
                <TriangleAlert size={14} />
                {t('jira.mineFailed', { site: site.name || site.baseUrl })}
                <span className="faint"> — {entry.error}</span>
              </p>
            )}
            {entry?.issues.map((issue) => (
              <JiraIssueRow key={issue.key} issue={issue} />
            ))}
          </div>
        );
      })}
      {!loaded && busy ? (
        <div className="details-loading">
          <Spinner />
        </div>
      ) : (
        loaded &&
        total === 0 &&
        !sites.some((site) => mine[site.id]?.error) && (
          <p className="muted my-work-none">{t('jira.mineNone')}</p>
        )
      )}
    </>
  );
}

/** Un ticket : statut en couleur, clé, titre, type et priorité, dernière modification. */
const JiraIssueRow = memo(function JiraIssueRow({ issue }: { issue: JiraIssue }) {
  const t = useT();
  const copy = (text: string) => {
    void navigator.clipboard.writeText(text);
    notify.flash(t('repo.menus.copied'));
  };
  return (
    <button
      type="button"
      className={`my-jira-issue ${jiraTone(issue)}`}
      title={issue.url}
      onClick={() => void openLink(issue.url)}
      onContextMenu={(e) =>
        openMenu(e, [
          `#${issue.key} · ${issue.summary.slice(0, 40)}`,
          {
            label: t('issues.mentions.openLink'),
            icon: <ExternalLink size={15} />,
            onClick: () => void openLink(issue.url),
          },
          {
            label: t('issues.mentions.copyRef'),
            icon: <Copy size={15} />,
            onClick: () => copy(issue.key),
          },
          {
            label: t('issues.mentions.copyLink'),
            icon: <Link2 size={15} />,
            onClick: () => copy(issue.url),
          },
        ])
      }
    >
      <span className="issue-mention-icon">
        <JiraIcon issue={issue} size={15} />
      </span>
      <span className="my-jira-main">
        <span className="my-jira-title">
          <span className="mono faint">{issue.key}</span> {issue.summary}
        </span>
        <span className="my-jira-meta faint">
          {[
            issue.issueType?.name,
            issue.priority?.name,
            // Jira écrit le décalage sans deux-points (`+0100`) : lu par `atlassianDate`.
            issue.updated && relativeTime(Date.parse(atlassianDate(issue.updated)) / 1000),
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </span>
      {issue.status && (
        <span className={`jira-status ${jiraTone(issue)}`}>{issue.status.name}</span>
      )}
    </button>
  );
});
