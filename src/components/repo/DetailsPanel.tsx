import { motion } from 'motion/react';
import { openInSystem } from '../../lib/open';
import { useEffect, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  Archive,
  BadgeCheck,
  Copy,
  FileDiff,
  FileText,
  FolderOpen,
  GitCommitHorizontal,
  Trash2,
} from 'lucide-react';
import { historyMenuItems } from './historyMenu';
import { useT } from '../../i18n';
import { git } from '../../lib/actions';
import { emailLink } from '../../lib/emailLink';
import { absoluteTime, formatTime, shortId } from '../../lib/format';
import { openLink } from '../../lib/openLink';
import type { CommitDetail, FileChange } from '../../lib/types';
import { useHeight } from '../../hooks/useHeight';
import { useWidthRef } from '../../hooks/useWidth';
import { useAvatars } from '../../store/avatars';
import { PANELS, belowColumnMax, belowColumns, useLayout } from '../../store/layout';
import { useRepoField, useRepos } from '../../store/repos';
import { useSettings } from '../../store/settings';
import { notify } from '../../store/toasts';
import { Avatar, Empty, Spinner } from '../ui';
import { LinkedText, useLinkRules } from '../LinkedText';
import { Markdown } from '../Markdown';
import { Splitter } from '../Splitter';
import { openMenu } from '../Menu';
import { FileList, FileViewToggle } from './FileList';
import { CommitMentions } from './IssueMentions';
import { openIssueHref } from '../../lib/openMention';
import { useHosted } from './issueTools';
import { supportsIssues } from '../../lib/issues';
import { commitRefs } from '../../lib/commitRefs';
import { WorkingTree } from './WorkingTree';
import { BelowDiff } from './BelowDiff';
import { CommitExplanation, ExplainButton } from './CommitExplanation';

/**
 * Panneau des détails : indexation et commit (modifications en cours) ou détails d'un
 * commit. À droite, en colonne ; en bas (`below`), en colonnes avec le diff du fichier
 * choisi.
 */
export function DetailsPanel({ path, below = false }: { path: string; below?: boolean }) {
  const t = useT();
  // Sélection, détail et branche vide seulement : un rechargement (état, références) ne
  // redessine pas le panneau tant que ces trois-là ne changent pas.
  const repo = useRepos(
    useShallow((s) => {
      const r = s.repos[path];
      return r ? { selection: r.selection, detail: r.detail, unborn: !!r.info?.head.unborn } : null;
    }),
  );
  const selection = repo?.selection;
  if (!repo) return null;
  if (selection?.kind === 'wip' || (!selection && repo.unborn))
    return <WorkingTree path={path} below={below} />;
  if (selection?.kind !== 'commit') {
    return <Empty icon={<GitCommitHorizontal size={36} />} title={t('repo.details.noSelection')} />;
  }
  if (!repo.detail || repo.detail.id !== selection.id) {
    return (
      <div className="details-loading">
        <Spinner />
      </div>
    );
  }
  return <CommitDetails path={path} detail={repo.detail} below={below} />;
}

/** Hauteur gardée pour la liste des fichiers (son en-tête et une ligne). */
const FILES_MIN = 64;

function CommitDetails({
  path,
  detail,
  below,
}: {
  path: string;
  detail: CommitDetail;
  below: boolean;
}) {
  const t = useT();
  const filesWidth = useLayout((s) => s.sizes.bottomFiles);
  const [outerRef, outerWidth] = useWidthRef<HTMLDivElement>();
  // Haut des détails : hauteur choisie au séparateur, la même pour tous les commits
  // (défilement au-delà) : le séparateur ne bouge plus selon la longueur du message.
  const headPanel = below ? 'detailsHeadBelow' : 'detailsHead';
  const headHeight = useLayout((s) => s.sizes[headPanel]);
  const [panelRef, panelShown] = useHeight<HTMLDivElement>();
  const [headRef, headShown] = useHeight<HTMLDivElement>();
  const relative = useSettings((s) => s.relativeDates);
  const lineCounts = useSettings((s) => s.lineCounts);
  const view = useRepoField(path, 'view');
  const commits = useRepoField(path, 'commits');
  const selectedFile =
    view?.kind === 'diff' && view.target.kind === 'commit' ? view.target.path : null;
  const [title, ...rest] = detail.message.split('\n');
  const body = rest.join('\n').trim();
  const sameCommitter =
    detail.committer.email === detail.author.email &&
    Math.abs(detail.committer.time - detail.author.time) < 60;
  const copy = (text: string, what: string) => {
    void navigator.clipboard.writeText(text);
    notify.flash(t('repo.details.copied', { what }));
  };
  const rules = useLinkRules(path);
  const hosted = useHosted(path);
  // Issues liées : mentions du moteur (si l'hébergeur gère les issues) et références des
  // règles personnalisées (Jira…), cherchées dans le message complet.
  const issuesHost = supportsIssues(hosted?.provider);
  const refs = useMemo(
    () => commitRefs(detail.message, issuesHost ? (detail.issues ?? []) : [], rules, hosted),
    [detail.message, detail.issues, issuesHost, rules, hosted],
  );
  const openHref = (href: string) => openIssueHref(path, href, hosted);
  const copyText = (text: string) => {
    void navigator.clipboard.writeText(text);
    notify.flash(t('repo.menus.copied'));
  };
  const showDiff = (file: FileChange) =>
    useRepos.getState().setView(path, {
      kind: 'diff',
      target: { kind: 'commit', id: detail.id, path: file.path },
    });
  // Avatars de l'auteur et du committer (commit hors de la partie visible du graphe).
  useEffect(() => {
    useAvatars.getState().request(path, [
      { email: detail.author.email, sha: detail.id },
      { email: detail.committer.email, sha: detail.id },
    ]);
  }, [path, detail]);
  const goTo = (id: string) => useRepos.getState().select(path, { kind: 'commit', id });
  // Stash : ses changements (fichiers non suivis compris) et ses actions ; seul le commit de
  // départ compte comme parent (les autres sont internes au stash).
  const stash = useRepos((s) => s.repos[path]?.stashes.find((x) => x.id === detail.id));
  const parents = stash ? detail.parents.slice(0, 1) : detail.parents;

  const column = (
    <>
      <div className="details-head" ref={headRef} style={{ height: headHeight }}>
        <div className="details-sha">
          <span className="mono">{shortId(detail.id)}</span>
          <button
            type="button"
            className="icon-btn small"
            title={t('repo.details.copySha')}
            onClick={() => copy(detail.id, 'SHA')}
          >
            <Copy size={13} />
          </button>
          <ExplainButton path={path} id={detail.id} />
          {/* Signature présente (non vérifiée : Gitsune n'a pas les clés publiques). */}
          {detail.signed && (
            <span className="badge signed-badge" title={t('repo.details.signedTitle')}>
              <BadgeCheck size={12} /> {t('repo.details.signed')}
            </span>
          )}
          {stash && (
            <span
              className="badge accent"
              title={t('repo.details.stashTitle', { ref: `stash@{${stash.index}}` })}
            >
              <Archive size={12} /> {t('repo.details.stash')}
            </span>
          )}
          {parents.length > 0 && (
            <span className="details-parents">
              {t('repo.details.parents', { count: parents.length })}
              {parents.map((p) => (
                <button
                  key={p}
                  type="button"
                  className="link mono"
                  onClick={() => goTo(p)}
                  disabled={!commits?.some((c) => c.id === p)}
                >
                  {shortId(p)}
                </button>
              ))}
            </span>
          )}
        </div>
        <h3 className="details-title">
          <LinkedText text={title} rules={rules} onOpen={openHref} />
        </h3>
        {stash && (
          <div className="details-stash-actions">
            <button
              type="button"
              className="btn small"
              onClick={() => void git.stashApply(path, stash.index, false)}
            >
              {t('repo.sidebar.stashApply')}
            </button>
            <button
              type="button"
              className="btn small"
              onClick={() => void git.stashApply(path, stash.index, true)}
            >
              {t('repo.sidebar.stashPop')}
            </button>
            <button
              type="button"
              className="btn small danger"
              onClick={() => git.stashDrop(path, stash.index, stash.message)}
            >
              <Trash2 size={13} /> {t('repo.sidebar.stashDrop')}
            </button>
          </div>
        )}
        {body && (
          <Markdown
            className="details-body"
            source={body}
            rules={rules}
            onOpen={openHref}
            indentedCode
          />
        )}
        <CommitExplanation path={path} id={detail.id} />
        <div className="details-people">
          <Person
            label={t('repo.details.author')}
            name={detail.author.name}
            email={detail.author.email}
            time={detail.author.time}
            relative={relative}
          />
          {!sameCommitter && (
            <Person
              label={t('repo.details.committedBy')}
              name={detail.committer.name}
              email={detail.committer.email}
              time={detail.committer.time}
              relative={relative}
            />
          )}
        </div>
        <CommitMentions path={path} mentions={refs.mentions} links={refs.links} hosted={hosted} />
      </div>
      <Splitter
        panel={headPanel}
        edge="end"
        orientation="horizontal"
        current={headShown || undefined}
        max={panelShown ? Math.max(panelShown - FILES_MIN, PANELS.detailsHead.min) : undefined}
      />
      <div className="details-files-head">
        <span>{t('common.changedFiles', { count: detail.files.length })}</span>
        <span className="grow" />
        {lineCounts && (
          <span className="file-stats">
            <span className="add">+{detail.additions}</span>
            <span className="del">−{detail.deletions}</span>
          </span>
        )}
        <FileViewToggle />
      </div>
      <div className="details-files">
        <FileList
          files={detail.files}
          selected={selectedFile}
          onOpen={showDiff}
          onContextMenu={(e, file) =>
            openMenu(e, [
              {
                label: t('repo.menus.showDiff'),
                icon: <FileDiff size={15} />,
                onClick: () => showDiff(file),
              },
              ...historyMenuItems(path, file.path, detail.id, file.status === 'deleted'),
              '-',
              {
                label: t('repo.menus.copyPath'),
                icon: <Copy size={15} />,
                onClick: () => copyText(file.path),
              },
              {
                label: t('repo.menus.copyName'),
                onClick: () => copyText(file.path.split('/').pop() ?? file.path),
              },
              file.status !== 'deleted' && {
                label: t('repo.menus.openFile'),
                icon: <FileText size={15} />,
                onClick: () => void openInSystem(`${path}/${file.path}`),
              },
            ])
          }
          onDirContextMenu={(e, dir, tree) =>
            openMenu(e, [
              `#${dir.path}`,
              {
                label: t('repo.menus.copyPath'),
                icon: <Copy size={15} />,
                onClick: () => copyText(dir.path),
              },
              {
                label: t('repo.menus.openFolder'),
                icon: <FolderOpen size={15} />,
                onClick: () => void openInSystem(`${path}/${dir.path}`),
              },
              '-',
              { label: t('repo.menus.expandAll'), onClick: tree.expandAll },
              { label: t('repo.menus.collapseAll'), onClick: tree.collapseAll },
            ])
          }
        />
      </div>
    </>
  );
  // En bas : en-tête et fichiers à gauche, diff du fichier choisi à droite.
  if (below) {
    const [filesShown] = belowColumns(outerWidth, [
      { width: filesWidth, min: PANELS.bottomFiles.min },
    ]);
    return (
      <motion.div
        key={detail.id}
        className="details below"
        ref={outerRef}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.16 }}
      >
        <div className="details-column" ref={panelRef} style={{ width: filesShown }}>
          {column}
        </div>
        <Splitter
          panel="bottomFiles"
          edge="end"
          max={belowColumnMax(outerWidth)}
          current={filesShown}
        />
        <BelowDiff path={path} kind="commit" />
      </motion.div>
    );
  }
  return (
    <motion.div
      key={detail.id}
      className="details"
      ref={panelRef}
      initial={{ opacity: 0, x: 8 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.16 }}
    >
      {column}
    </motion.div>
  );
}

function Person({
  label,
  name,
  email,
  time,
  relative,
}: {
  label: string;
  name: string;
  email: string;
  time: number;
  relative: boolean;
}) {
  const t = useT(); // redessine aussi les dates relatives au changement de langue
  const link = emailLink(email);
  return (
    <div className="person">
      <Avatar name={name} email={email} size={30} />
      <div className="person-text">
        <div>
          <strong>{name}</strong> <span className="faint">{label}</span>
        </div>
        <div className="faint">
          {link ? (
            <button
              type="button"
              className="link-btn person-email"
              title={
                link.kind === 'mail'
                  ? t('repo.details.mailTo', { email })
                  : t('repo.details.profile', { login: link.login, host: link.host })
              }
              onClick={() => void openLink(link.href)}
            >
              {email}
            </button>
          ) : (
            email
          )}{' '}
          · <span title={absoluteTime(time)}>{formatTime(time, relative)}</span>
        </div>
      </div>
    </div>
  );
}
