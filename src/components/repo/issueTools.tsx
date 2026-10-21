import { Copy, ExternalLink, GitBranchPlus } from 'lucide-react';
import type { Translate } from '../../i18n';
import { backend } from '../../lib/backend';
import { issueBranchName } from '../../lib/issues';
import type { HostedRepo, Issue, IssueLabel, IssueUser } from '../../lib/types';
import { useIssues } from '../../store/issues';
import { useRepo, useRepos } from '../../store/repos';
import { notify } from '../../store/toasts';
import { useUi } from '../../store/ui';
import { openMenu } from '../Menu';
import { Avatar } from '../ui';
import { LabelChip, type PickerItem } from './IssueParts';

/*
 * Outils des vues d'issues (hors composants) : état affiché, éléments des sélecteurs,
 * branche pour une issue, menu contextuel.
 */

/** Éléments du sélecteur d'étiquettes. */
export const labelItems = (labels: IssueLabel[]): PickerItem[] =>
  labels.map((l) => ({
    id: l.name,
    keywords: `${l.name} ${l.description ?? ''}`,
    label: (
      <span className="picker-label">
        <LabelChip label={l} small />
        {l.description && <span className="faint ellipsis">{l.description}</span>}
      </span>
    ),
  }));

/** Éléments du sélecteur de personnes. */
export const userItems = (users: IssueUser[]): PickerItem[] =>
  users.map((u) => ({
    id: u.login,
    keywords: u.login,
    label: (
      <span className="picker-label">
        <Avatar name={u.login} url={u.avatarUrl} size={18} />
        {u.login}
      </span>
    ),
  }));

/** Ouvre le dialogue de création de branche, prérempli pour une issue. */
export function branchForIssue(path: string, issue: Pick<Issue, 'number' | 'title'>) {
  const head = useRepos.getState().repos[path]?.info?.head;
  useUi.getState().open({
    kind: 'branch',
    path,
    from: head?.commit ?? 'HEAD',
    fromLabel: head?.branch ?? head?.commit?.slice(0, 7) ?? 'HEAD',
    name: issueBranchName(issue.number, issue.title),
  });
}

/** Hébergeur du remote principal (`origin`, sinon le premier). */
export function useHosted(path: string): HostedRepo | null {
  const remotes = useRepo(path)?.info?.remotes;
  return remotes?.find((r) => r.name === 'origin')?.hosted ?? remotes?.[0]?.hosted ?? null;
}

/** Menu contextuel d'une issue (liste, barre latérale). */
export function issueMenu(event: React.MouseEvent, path: string, issue: Issue, t: Translate) {
  const copyText = (text: string) => {
    void navigator.clipboard.writeText(text);
    notify.info(t('repo.menus.copied'));
  };
  const store = useIssues.getState();
  openMenu(event, [
    `##${issue.number} · ${issue.title}`,
    {
      label: t('issues.openInBrowser', { provider: 'GitHub' }),
      icon: <ExternalLink size={15} />,
      onClick: () => void backend.openUrl(issue.url),
    },
    {
      label: t('issues.detail.createBranchTitle'),
      icon: <GitBranchPlus size={15} />,
      onClick: () => branchForIssue(path, issue),
    },
    '-',
    issue.state === 'open'
      ? {
          label: t('issues.detail.closeAs'),
          children: [
            {
              label: t('issues.detail.closeCompleted'),
              onClick: () => void store.setState(path, issue.number, true, 'completed'),
            },
            {
              label: t('issues.detail.closeNotPlanned'),
              onClick: () => void store.setState(path, issue.number, true, 'not-planned'),
            },
          ],
        }
      : {
          label: t('issues.detail.reopen'),
          onClick: () => void store.setState(path, issue.number, false),
        },
    '-',
    {
      label: t('issues.menu.copyLink'),
      icon: <Copy size={15} />,
      onClick: () => copyText(issue.url),
    },
    {
      label: t('issues.menu.copyTitle'),
      onClick: () => copyText(`#${issue.number} ${issue.title}`),
    },
  ]);
}
