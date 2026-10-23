import { motion } from 'motion/react';
import {
  ChevronDown,
  CircleCheck,
  CircleSlash,
  ExternalLink,
  GitBranchPlus,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  KanbanSquare,
  Milestone,
  Pencil,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { useT } from '../../i18n';
import { openLink } from '../../lib/openLink';
import { formatTime } from '../../lib/format';
import { issueFeatures, issueStateInfo, userName } from '../../lib/issues';
import type { IssueDetail as Detail, IssueUser } from '../../lib/types';
import { useIssues, useRepoIssues } from '../../store/issues';
import { useSettings } from '../../store/settings';
import { notify } from '../../store/toasts';
import { LinkedText, useLinkRules } from '../LinkedText';
import { Markdown } from '../Markdown';
import { openMenuBelow } from '../Menu';
import { Avatar, Spinner } from '../ui';
import {
  HostError,
  IssueStateIcon,
  LabelChip,
  Picker,
  ShortError,
  WorkItemType,
} from './IssueParts';
import { branchForIssue, labelItems, openOnLabel, useHosted, userItems } from './issueTools';

/**
 * Détail d'une issue, à droite de la liste : texte, commentaires, étiquettes, personnes
 * assignées, projets et PR liées. Les modifications partent tout de suite chez l'hébergeur.
 */
export function IssueDetailPanel({ path, number }: { path: string; number: number }) {
  const t = useT();
  const data = useRepoIssues(path);
  const detail = data.details[number];
  const fromList =
    data.list?.items.find((i) => i.number === number) ??
    data.open?.items.find((i) => i.number === number);
  const store = useIssues.getState();

  return (
    <motion.aside
      className="issue-detail"
      initial={{ opacity: 0, x: 24 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 24 }}
      transition={{ type: 'spring', stiffness: 380, damping: 34 }}
    >
      {detail ? (
        <DetailBody key={number} path={path} detail={detail} />
      ) : data.detailError ? (
        <>
          <PanelClose path={path} />
          <HostError error={data.detailError} provider={data.list?.hosted?.provider} />
          <div className="row-gap center">
            <button
              type="button"
              className="btn"
              onClick={() => void store.loadDetail(path, number)}
            >
              {t('issues.detail.retry')}
            </button>
          </div>
        </>
      ) : (
        <>
          <PanelClose path={path} />
          {fromList && (
            <div className="issue-detail-head">
              <h2>
                {fromList.title} <span className="faint">#{number}</span>
              </h2>
            </div>
          )}
          <div className="details-loading">
            <Spinner />
          </div>
        </>
      )}
    </motion.aside>
  );
}

function PanelClose({ path }: { path: string }) {
  const t = useT();
  return (
    <button
      type="button"
      className="icon-btn issue-detail-close"
      title={t('issues.detail.close')}
      onClick={() => useIssues.getState().select(path, null)}
    >
      <X size={16} />
    </button>
  );
}

function DetailBody({ path, detail }: { path: string; detail: Detail }) {
  const t = useT();
  const rules = useLinkRules(path);
  const relative = useSettings((s) => s.relativeDates);
  const data = useRepoIssues(path);
  const store = useIssues.getState();
  const issue = detail.issue;
  const state = issueStateInfo(issue);
  const hosted = useHosted(path);
  const features = issueFeatures(hosted?.provider);
  const singleAssignee = !!data.meta?.singleAssignee;
  // Bitbucket : une seule composante (présentée comme étiquette) par issue.
  const singleLabel = hosted?.provider === 'bitbucket';
  const [picker, setPicker] = useState<{
    kind: 'labels' | 'assignees';
    anchor: HTMLElement;
  } | null>(null);
  // Choix en cours dans un sélecteur : envoyé à l'hébergeur à sa fermeture (une requête).
  const [draft, setDraft] = useState<string[]>([]);
  const author = issue.author ? userName(issue.author) : t('issues.ghost');
  const viewer = data.list?.viewer ?? data.open?.viewer ?? data.meta?.viewer ?? null;

  const openPicker = (kind: 'labels' | 'assignees', anchor: HTMLElement) => {
    setDraft(
      kind === 'labels' ? issue.labels.map((l) => l.name) : issue.assignees.map((a) => a.login),
    );
    setPicker({ kind, anchor });
    void store.loadMeta(path);
  };
  const single = picker?.kind === 'labels' ? singleLabel : singleAssignee;
  const closePicker = (chosen: string[] = draft) => {
    if (!picker) return;
    const before =
      picker.kind === 'labels'
        ? issue.labels.map((l) => l.name)
        : issue.assignees.map((a) => a.login);
    const changed = before.length !== chosen.length || before.some((x) => !chosen.includes(x));
    if (changed) void store.update(path, issue.number, { [picker.kind]: chosen });
    setPicker(null);
  };
  // Personnes proposées : assignables, plus celles déjà assignées (même si elles ne le sont plus).
  const people: IssueUser[] = [
    ...issue.assignees,
    ...(data.meta?.assignees ?? []).filter(
      (u) => !issue.assignees.some((a) => a.login === u.login),
    ),
  ];

  const closeMenu = (anchor: HTMLElement) => {
    // Pas de « non prévue » chez GitLab : la fermeture est directe.
    if (!features.notPlanned) {
      void store.setState(path, issue.number, true, 'completed');
      return;
    }
    openMenuBelow(anchor, [
      `#${t('issues.detail.closeAs')}`,
      {
        label: t('issues.detail.closeCompleted'),
        icon: <CircleCheck size={15} className="issue-state completed" />,
        onClick: () => void store.setState(path, issue.number, true, 'completed'),
      },
      {
        label: t('issues.detail.closeNotPlanned'),
        icon: <CircleSlash size={15} className="issue-state not-planned" />,
        onClick: () => void store.setState(path, issue.number, true, 'not-planned'),
      },
    ]);
  };

  const projectsMenu = (anchor: HTMLElement) => {
    const show = (items: { id: string; title: string; linked: boolean }[]) =>
      openMenuBelow(anchor, [
        `#${t('issues.detail.addToProject')}`,
        ...items
          .filter((p) => !detail.projects.some((x) => x.projectId === p.id))
          .map((p) => ({
            label: p.linked ? `${p.title} · ${t('issues.board.linked')}` : p.title,
            icon: <KanbanSquare size={15} />,
            onClick: () => void store.addToProject(path, p.id, issue),
          })),
      ]);
    const projects = useIssues.getState().repos[path]?.projects;
    if (projects) show(projects.items.filter((p) => !p.closed));
    else
      void store.loadProjects(path).then(() => {
        const loaded = useIssues.getState().repos[path]?.projects;
        if (loaded?.error) notify.error(t('issues.errors.addToProject'), loaded.error);
        else show((loaded?.items ?? []).filter((p) => !p.closed));
      });
  };

  return (
    <div className="issue-detail-scroll">
      <PanelClose path={path} />
      <div className="issue-detail-head">
        <h2>
          <LinkedText text={issue.title} rules={rules} />{' '}
          <span className="faint">#{issue.number}</span>
        </h2>
        <div className="issue-detail-meta">
          <span className={`issue-state-badge ${state.tone}`} title={t(state.key)}>
            <IssueStateIcon issue={issue} size={14} />
            {/* État de l'hébergeur (Active, Resolved, on hold…) quand il en a un. */}
            {issue.stateName ? (
              <span className="issue-state-name">{issue.stateName}</span>
            ) : (
              t(state.key)
            )}
          </span>
          <span className="muted">
            {t('issues.detail.openedBy', {
              author,
              when: formatTime(issue.createdAt, relative),
            })}
          </span>
        </div>
        <div className="issue-detail-actions">
          <button
            type="button"
            className="btn small"
            title={t('issues.detail.createBranchTitle')}
            onClick={() => branchForIssue(path, issue)}
          >
            <GitBranchPlus size={14} /> {t('issues.detail.createBranch')}
          </button>
          {issue.state === 'open' ? (
            <button type="button" className="btn small" onClick={(e) => closeMenu(e.currentTarget)}>
              <CircleCheck size={14} /> {t('issues.detail.closeIssue')}
              {features.notPlanned && <ChevronDown size={13} />}
            </button>
          ) : (
            <button
              type="button"
              className="btn small"
              onClick={() => void store.setState(path, issue.number, false)}
            >
              <RotateCcw size={14} /> {t('issues.detail.reopen')}
            </button>
          )}
          <span className="grow" />
          <button
            type="button"
            className="icon-btn"
            title={openOnLabel(t, hosted)}
            onClick={() => void openLink(issue.url)}
          >
            <ExternalLink size={15} />
          </button>
        </div>
      </div>

      <div className="issue-facts">
        {issue.workItemType && (
          <Fact title={t('issues.detail.type')}>
            <WorkItemType kind={issue.workItemType} />
          </Fact>
        )}
        <Fact
          title={t('issues.detail.labels')}
          action={
            <button
              type="button"
              className="icon-btn small"
              title={t('issues.detail.edit')}
              onClick={(e) => openPicker('labels', e.currentTarget)}
            >
              <Pencil size={13} />
            </button>
          }
        >
          {issue.labels.length ? (
            <span className="issue-fact-chips">
              {issue.labels.map((l) => (
                <LabelChip key={l.name} label={l} />
              ))}
            </span>
          ) : (
            <span className="faint">{t('issues.detail.none')}</span>
          )}
        </Fact>
        <Fact
          title={t('issues.detail.assignees')}
          action={
            <button
              type="button"
              className="icon-btn small"
              title={t('issues.detail.edit')}
              onClick={(e) => openPicker('assignees', e.currentTarget)}
            >
              <Pencil size={13} />
            </button>
          }
        >
          {issue.assignees.length ? (
            <span className="issue-fact-people">
              {issue.assignees.map((a) => (
                <span key={a.login} className="issue-person" title={a.name ? a.login : undefined}>
                  <Avatar name={userName(a)} url={a.avatarUrl} size={18} /> {userName(a)}
                </span>
              ))}
            </span>
          ) : (
            <span className="faint">
              {t('issues.detail.nobody')}
              {viewer && (
                <>
                  {' · '}
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => void store.update(path, issue.number, { assignees: [viewer] })}
                  >
                    {t('issues.detail.assignMe')}
                  </button>
                </>
              )}
            </span>
          )}
        </Fact>
        {issue.milestone && (
          <Fact
            title={t(
              hosted?.provider === 'azure'
                ? 'issues.board.columns.iteration'
                : 'issues.detail.milestone',
            )}
          >
            <span className="issue-milestone-value">
              <Milestone size={13} /> {issue.milestone}
            </span>
          </Fact>
        )}
        {features.boards && (
          <Fact
            title={t(`issues.detail.${features.boardsTab}`)}
            action={
              features.addToProject &&
              !detail.projectsError && (
                <button
                  type="button"
                  className="icon-btn small"
                  title={t('issues.detail.addToProject')}
                  onClick={(e) => projectsMenu(e.currentTarget)}
                >
                  <Plus size={14} />
                </button>
              )
            }
          >
            {detail.projectsError ? (
              <ShortError error={detail.projectsError} hosted={hosted} />
            ) : detail.projects.length ? (
              <span className="issue-fact-list">
                {detail.projects.map((p) => (
                  <button
                    key={`${p.projectId}:${p.itemId}`}
                    type="button"
                    className="issue-project"
                    onClick={() => {
                      store.patch(path, { tab: 'projects' });
                      void store.openProject(path, p.projectId);
                      if (!useIssues.getState().repos[path]?.projects)
                        void store.loadProjects(path);
                    }}
                  >
                    <KanbanSquare size={13} />
                    <span className="ellipsis">{p.projectTitle}</span>
                    <span className="badge">{p.status ?? t('issues.detail.noStatus')}</span>
                  </button>
                ))}
              </span>
            ) : (
              <span className="faint">
                {t(features.addToProject ? 'issues.detail.noProjects' : 'issues.detail.noBoards')}
              </span>
            )}
          </Fact>
        )}
        {detail.linkedPullRequests.length > 0 && (
          <Fact
            title={t(
              hosted?.provider === 'gitlab' ? 'issues.detail.linkedMrs' : 'issues.detail.linkedPrs',
            )}
          >
            <span className="issue-fact-list">
              {detail.linkedPullRequests.map((pr) => (
                <button
                  key={pr.number}
                  type="button"
                  className="issue-linked-pr"
                  title={pr.url}
                  onClick={() => void openLink(pr.url)}
                >
                  <span className={`pr-state ${pr.state}`}>
                    {pr.state === 'merged' ? (
                      <GitMerge size={14} />
                    ) : pr.state === 'closed' ? (
                      <GitPullRequestClosed size={14} />
                    ) : (
                      <GitPullRequest size={14} />
                    )}
                  </span>
                  <span className="ellipsis">{pr.title}</span>
                  <span className="faint">#{pr.number}</span>
                </button>
              ))}
            </span>
          </Fact>
        )}
      </div>

      <div className="issue-thread">
        <CommentCard
          author={issue.author}
          fallback={author}
          header={t('issues.detail.openedBy', {
            author,
            when: formatTime(issue.createdAt, relative),
          })}
        >
          {detail.body.trim() ? (
            <Markdown source={detail.body} rules={rules} base={issue.url} />
          ) : (
            <p className="faint">{t('issues.detail.noDescription')}</p>
          )}
        </CommentCard>
        {detail.comments.map((c) => (
          <CommentCard
            key={c.id}
            author={c.author}
            fallback={t('issues.ghost')}
            header={t('issues.detail.commentedBy', {
              author: c.author ? userName(c.author) : t('issues.ghost'),
              when: formatTime(c.createdAt, relative),
            })}
          >
            <Markdown source={c.body} rules={rules} base={c.url || issue.url} />
          </CommentCard>
        ))}
        <Composer path={path} number={issue.number} open={issue.state === 'open'} />
      </div>

      <Picker
        anchor={picker?.anchor ?? null}
        items={
          picker?.kind === 'labels'
            ? labelItems(data.meta?.labels ?? issue.labels)
            : userItems(people)
        }
        selected={draft}
        onChange={(next) => {
          setDraft(next);
          // Choix unique (Azure, Bitbucket) : envoyé tout de suite, la bulle se ferme.
          if (single) closePicker(next);
        }}
        onClose={() => closePicker()}
        multiple={!single}
      />
    </div>
  );
}

/** Ligne de la fiche : intitulé à gauche, valeur au milieu, action (crayon, +) à droite. */
function Fact({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="issue-fact">
      <div className="issue-fact-title">{title}</div>
      <div className="issue-fact-body">{children}</div>
      <div className="issue-fact-action">{action}</div>
    </div>
  );
}

function CommentCard({
  author,
  fallback,
  header,
  children,
}: {
  author: IssueUser | null;
  fallback: string;
  header: string;
  children: React.ReactNode;
}) {
  return (
    <motion.div
      className="issue-comment"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18 }}
    >
      <Avatar name={author ? userName(author) : fallback} url={author?.avatarUrl} size={28} />
      <div className="issue-comment-card">
        <div className="issue-comment-head">{header}</div>
        <div className="issue-comment-body">{children}</div>
      </div>
    </motion.div>
  );
}

/** Zone de commentaire : Ctrl+Entrée envoie ; « Commenter et fermer » en un geste. */
function Composer({ path, number, open }: { path: string; number: number; open: boolean }) {
  const t = useT();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const store = useIssues.getState();
  const send = async (andClose: boolean) => {
    if (!text.trim() || busy) return;
    setBusy(true);
    const ok = await store.comment(path, number, text);
    if (ok) {
      setText('');
      if (andClose) await store.setState(path, number, true, 'completed');
    }
    setBusy(false);
  };
  return (
    <div className="issue-composer">
      <textarea
        className="input"
        rows={3}
        value={text}
        placeholder={t('issues.detail.commentPlaceholder')}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            void send(false);
          }
        }}
      />
      <div className="issue-composer-actions">
        {busy && <Spinner />}
        <span className="grow" />
        {open && (
          <button
            type="button"
            className="btn small"
            disabled={!text.trim() || busy}
            onClick={() => void send(true)}
          >
            <CircleCheck size={14} /> {t('issues.detail.commentAndClose')}
          </button>
        )}
        <button
          type="button"
          className="btn primary small"
          disabled={!text.trim() || busy}
          onClick={() => void send(false)}
        >
          {t('issues.detail.comment')}
        </button>
      </div>
    </div>
  );
}
