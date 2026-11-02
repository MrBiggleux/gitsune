import { Ticket, TicketCheck, UserRound } from 'lucide-react';
import { memo } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '../../i18n';
import { jiraTone } from '../../lib/jira';
import type { RuleMatch } from '../../lib/links';
import { openLink } from '../../lib/openLink';
import type { JiraIssue } from '../../lib/types';
import { useJira } from '../../store/jira';
import { useLinkIssue } from '../../store/jiraIssues';

export function JiraIcon({ issue, size }: { issue: JiraIssue | null | undefined; size: number }) {
  return issue?.status?.category === 'done' ? <TicketCheck size={size} /> : <Ticket size={size} />;
}

/** Carte au survol d'une pastille Jira : clé, statut, type, priorité, titre, assigné. */
export function JiraCard({
  anchor,
  link,
  issue,
}: {
  anchor: DOMRect;
  link: RuleMatch;
  issue: JiraIssue | null | undefined;
}) {
  const t = useT();
  const siteName = useJira((s) => s.sites.find((site) => site.id === link.jiraSite)?.name);
  const width = 320;
  const left = Math.max(8, Math.min(anchor.left, window.innerWidth - width - 8));
  const below = anchor.bottom + 6;
  const style =
    below + 130 > window.innerHeight
      ? { left, bottom: window.innerHeight - anchor.top + 6, width }
      : { left, top: below, width };
  return createPortal(
    <div className={`issue-hovercard jira ${jiraTone(issue)}`} style={style} role="tooltip">
      <div className="issue-hovercard-head">
        <JiraIcon issue={issue} size={14} />
        <span className="mono">{link.text}</span>
        {issue?.status && (
          <span className={`jira-status ${jiraTone(issue)}`}>{issue.status.name}</span>
        )}
        {issue?.issueType && <span className="badge">{issue.issueType.name}</span>}
        {issue?.priority && <span className="badge">{issue.priority.name}</span>}
      </div>
      <div className="issue-hovercard-title">
        {issue ? issue.summary : issue === null ? t('jira.notFound') : t('issues.mentions.unknown')}
      </div>
      {issue && (
        <div className="jira-assignee">
          <UserRound size={12} />
          {issue.assignee?.name ?? t('jira.unassigned')}
        </div>
      )}
      <div className="issue-hovercard-url">{siteName ?? link.rule}</div>
    </div>,
    document.body,
  );
}

/** Une référence Jira dans le détail d'un commit : clé, titre, statut, assigné. */
export const JiraRow = memo(function JiraRow({
  link,
  onMenu,
}: {
  link: RuleMatch;
  onMenu: (e: React.MouseEvent) => void;
}) {
  const t = useT();
  const issue = useLinkIssue(link);
  return (
    <button
      type="button"
      className={`issue-mention-row jira ${jiraTone(issue)}`}
      title={link.url}
      onClick={() => void openLink(issue?.url ?? link.url)}
      onContextMenu={onMenu}
    >
      <span className="issue-mention-icon">
        <JiraIcon issue={issue} size={14} />
      </span>
      <span className="issue-mention-ref mono">{link.text}</span>
      <span className="issue-mention-title">
        {issue ? issue.summary : issue === null ? t('jira.notFound') : t('issues.mentions.unknown')}
      </span>
      {issue?.assignee && <span className="jira-assignee faint">{issue.assignee.name}</span>}
      {issue?.status && (
        <span className={`jira-status ${jiraTone(issue)}`}>{issue.status.name}</span>
      )}
    </button>
  );
});
