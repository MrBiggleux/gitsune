import { AnimatePresence, motion } from 'motion/react';
import {
  Archive,
  ArrowUpDown,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronRight,
  Cloud,
  Eye,
  EyeOff,
  Folder,
  GitBranch,
  GitPullRequest,
  CircleDot,
  Monitor,
  Plus,
  Search,
  Tag,
  Trash2,
  GitCommitVertical,
  Lock,
  FolderTree,
} from 'lucide-react';
import { memo, useDeferredValue, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useT } from '../../i18n';
import type { SidebarSection } from '../../lib/sidebarSections';
import { git, mainRemote } from '../../lib/actions';
import { groupStacks } from '../../lib/prStacks';
import { sortTags, type TagSort } from '../../lib/refSort';
import type { RefInfo, StashInfo } from '../../lib/types';
import { useIssues } from '../../store/issues';
import { formatShortcut } from '../../lib/shortcuts';
import { requestTogglePanel } from '../../store/layout';
import { useRepos } from '../../store/repos';
import { useShallow } from 'zustand/react/shallow';
import { issueMenu } from './issueTools';
import { useSettings } from '../../store/settings';
import { useUi } from '../../store/ui';
import { openMenu, openMenuBelow } from '../Menu';
import { refMenu, remoteMenu } from './refMenu';
import { SubmodulesSection } from './SubmodulesSection';
import { WorktreesSection } from './WorktreesSection';
import { useBranchWorktree } from '../../store/worktrees';
import { sectionMenu } from './sidebarMenu';
import { GoneMark, RemoteMergedMark } from './GoneMark';
import { refreshMergeStates, refreshRemoteMergeStates } from '../../store/mergeStates';
import {
  useHiddenCount,
  useProtected,
  useRepoSettings,
  useVisibleRefs,
} from '../../store/repoSettings';

interface TreeNode {
  name: string;
  key: string;
  ref?: RefInfo;
  children: TreeNode[];
}

const collator = new Intl.Collator();

/** Arbre des branches d'après les « / » de leur nom (feature/x, feature/y → dossier feature). */
function buildTree(refs: RefInfo[], strip = 0): TreeNode[] {
  const root: TreeNode = { name: '', key: '', children: [] };
  // Dossiers par nœud et par nom : pas de recherche linéaire dans les enfants (des milliers
  // de branches à plat).
  const folders = new Map<TreeNode, Map<string, TreeNode>>();
  for (const ref of refs) {
    const parts = ref.shorthand.split('/').slice(strip);
    let node = root;
    parts.forEach((part, i) => {
      const leaf = i === parts.length - 1;
      if (leaf) {
        node.children.push({ name: part, key: parts.join('/'), children: [], ref });
        return;
      }
      let byName = folders.get(node);
      if (!byName) folders.set(node, (byName = new Map()));
      let child = byName.get(part);
      if (!child) {
        child = { name: part, key: parts.slice(0, i + 1).join('/'), children: [] };
        byName.set(part, child);
        node.children.push(child);
      }
      node = child;
    });
  }
  const sort = (nodes: TreeNode[]): TreeNode[] =>
    nodes
      .sort((a, b) => Number(!!a.ref) - Number(!!b.ref) || collator.compare(a.name, b.name))
      .map((n) => ({ ...n, children: sort(n.children) }));
  return sort(root.children);
}

/**
 * Accès rapide aux modifications en cours : sélectionne la ligne « Modifications en cours »
 * du graphe et affiche le panneau Staging / Commit (comme Ctrl+Maj+M).
 */
function ChangesEntry({
  path,
  changes,
  onNavigate,
}: {
  path: string;
  changes: number;
  onNavigate?: () => void;
}) {
  const t = useT();
  // Sélecteur étroit : seul ce booléen fait re-rendre l'entrée quand la sélection change.
  const active = useRepos((s) => s.repos[path]?.selection?.kind === 'wip');
  const shortcut = formatShortcut({ mod: true, shift: true, key: 'M' }, t);
  return (
    <button
      type="button"
      className={`side-changes${active ? ' active' : ''}`}
      title={`${t('repo.view.goToChanges')} (${shortcut})`}
      onClick={() => {
        requestTogglePanel('changes');
        onNavigate?.();
      }}
    >
      <GitCommitVertical size={14} />
      <span className="side-title">{t('repo.sidebar.currentChanges')}</span>
      <kbd className="kbd side-shortcut">{shortcut}</kbd>
      <span className={`side-count${changes ? ' has-changes' : ''}`}>{changes}</span>
    </button>
  );
}

/**
 * Panneau gauche : branches locales, remotes, pull requests, issues, sous-modules, tags et
 * remises ; chaque section peut être masquée (clic droit sur son titre).
 */
export const Sidebar = memo(function Sidebar({
  path,
  onNavigate,
}: {
  path: string;
  onNavigate?: () => void;
}) {
  const t = useT();
  // Astuce React : `useShallow` compare champ par champ ; la barre latérale ne se re-rend
  // pas quand seuls la sélection ou le détail du commit changent.
  const repo = useRepos(
    useShallow((s) => {
      const r = s.repos[path];
      return r ? { info: r.info, refs: r.refs, prs: r.prs, stashes: r.stashes } : undefined;
    }),
  );
  const [filter, setFilter] = useState('');
  // Sections masquées (Réglages › Apparence, ou clic droit sur un titre) : pas dessinées.
  const hidden = useSettings((s) => s.sidebarHidden);
  const shows = (section: SidebarSection) => !hidden.includes(section);
  const showPrs = shows('prs');
  const prGroups = useMemo(
    () => (showPrs ? groupStacks(repo?.prs?.items ?? []) : []),
    [repo?.prs, showPrs],
  );
  const openIssues = useIssues((s) => s.repos[path]?.open);
  // Branches masquées (paramètres du dépôt › Graphe) : retirées, sauf si on les montre.
  const visible = useVisibleRefs(path, repo?.refs);
  const hiddenCount = useHiddenCount(path, repo?.refs);
  const showHidden = useRepoSettings((s) => !!s.showHidden[path]);
  // Astuce React : filtre « en retard » (`useDeferredValue`) : la saisie reste fluide, la
  // liste suit quand React a le temps (des milliers de branches et de tags).
  const deferredFilter = useDeferredValue(filter);
  const refs = useMemo(() => {
    const q = deferredFilter.trim().toLowerCase();
    return visible.filter((r) => !q || r.shorthand.toLowerCase().includes(q));
  }, [visible, deferredFilter]);
  const tagSort = useSettings((s) => s.tagSort);
  // Arbres et tri des tags : recalculés seulement quand les références changent (pas à
  // chaque rendu de la barre latérale, sections repliées comprises).
  const remoteNames = repo?.info?.remotes;
  const trees = useMemo(() => {
    const locals = refs.filter((r) => r.kind === 'local');
    const remoteRefs = refs.filter((r) => r.kind === 'remote' && !r.shorthand.endsWith('/HEAD'));
    const tags = refs.filter((r) => r.kind === 'tag');
    const byRemote = new Map(
      (remoteNames ?? []).map((r) => [
        r.name,
        buildTree(
          remoteRefs.filter((ref) => ref.shorthand.startsWith(`${r.name}/`)),
          1,
        ),
      ]),
    );
    return { locals, localTree: buildTree(locals), remoteRefs, byRemote, tags };
  }, [refs, remoteNames]);
  const sortedTags = useMemo(() => sortTags(trees.tags, tagSort), [trees.tags, tagSort]);
  // Branches dont la branche suivie a disparu : fusionnées (squash, rebase…) ou non ?
  useEffect(() => {
    void refreshMergeStates(path);
  }, [path, repo?.refs]);
  // Option « Branches distantes fusionnées » : analyse des branches distantes (par lots).
  const remoteMergeMarks = useSettings((s) => s.remoteMergeMarks);
  useEffect(() => {
    if (remoteMergeMarks) void refreshRemoteMergeStates(path);
  }, [path, repo?.refs, remoteMergeMarks]);
  if (!repo?.info) return null;

  const { locals, remoteRefs, tags } = trees;
  const remotes = repo.info.remotes.map((r) => r.name);
  const prs = repo.prs?.items ?? [];
  // PR empilées : la base, puis celles posées dessus, indentées sous elle.
  const prRows = prGroups
    .flatMap((g) =>
      g.kind === 'single'
        ? [{ pr: g.pr, depth: 0, stacked: false }]
        : g.entries.map((e) => ({ pr: e.pr, depth: e.depth, stacked: true })),
    )
    .slice(0, 12);
  const forced = filter.trim().length > 0;
  // Le filtre ne porte que sur les branches et les tags : inutile si tout est masqué.
  const filterable = shows('local') || shows('remote') || shows('tags');

  const select = (id: string) => {
    useRepos.getState().select(path, { kind: 'commit', id });
    onNavigate?.();
  };

  return (
    <div className="sidebar">
      {filterable && (
        <div className="sidebar-filter">
          <Search size={14} />
          <input
            className="sidebar-filter-input"
            placeholder={t('repo.sidebar.filter')}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setFilter('')}
          />
        </div>
      )}
      <div className="sidebar-scroll">
        <ChangesEntry path={path} changes={repo.info.changes} onNavigate={onNavigate} />
        {hiddenCount > 0 && (
          <button
            type="button"
            className={`side-hidden${showHidden ? ' shown' : ''}`}
            title={t('repoSettings.graph.toggleTitle')}
            onClick={() => {
              useRepoSettings.getState().toggleHidden(path);
              // Le graphe suit : historique relu avec ou sans ces branches.
              void useRepos.getState().refresh(path);
            }}
          >
            {showHidden ? <Eye size={13} /> : <EyeOff size={13} />}
            <span className="side-title">
              {t(showHidden ? 'repoSettings.graph.shown' : 'repoSettings.graph.hidden', {
                count: hiddenCount,
              })}
            </span>
          </button>
        )}
        {shows('local') && (
          <Section
            id="local"
            title={t('repo.sidebar.localBranches')}
            icon={<Monitor size={14} />}
            count={locals.length}
            forced={forced}
            action={{
              icon: <Plus size={14} />,
              title: t('repo.sidebar.newBranch'),
              onClick: () =>
                useUi.getState().open({
                  kind: 'branch',
                  path,
                  from: repo.info!.head.commit ?? 'HEAD',
                  fromLabel: repo.info!.head.branch ?? 'HEAD',
                }),
            }}
          >
            <Tree nodes={trees.localTree} path={path} onSelect={select} forced={forced} />
          </Section>
        )}

        {shows('remote') && (
          <Section
            id="remote"
            title={t('repo.sidebar.remotes')}
            icon={<Cloud size={14} />}
            count={remoteRefs.length}
            forced={forced}
            defaultOpen={false}
            action={{
              icon: <Plus size={14} />,
              title: t('repo.sidebar.addRemote'),
              onClick: () => useUi.getState().open({ kind: 'remote', path }),
            }}
          >
            {remotes.map((remote) => (
              <Folderish
                key={remote}
                name={remote}
                icon={<Cloud size={13} />}
                depth={0}
                forced={forced}
                defaultOpen={remote === 'origin'}
                onContextMenu={(e) => openMenu(e, remoteMenu(path, remote))}
              >
                <Tree
                  nodes={trees.byRemote.get(remote) ?? []}
                  path={path}
                  onSelect={select}
                  depth={1}
                  forced={forced}
                />
              </Folderish>
            ))}
          </Section>
        )}

        {shows('worktrees') && <WorktreesSection path={path} />}

        {showPrs && prs.length > 0 && (
          <Section
            id="prs"
            title={t('repo.sidebar.pullRequests')}
            icon={<GitPullRequest size={14} />}
            count={prs.length}
            forced={false}
          >
            {prRows.map(({ pr, depth, stacked }) => (
              <button
                key={pr.id}
                type="button"
                className={`side-item${stacked ? ' stacked' : ''}${depth ? ' stacked-child' : ''}`}
                style={
                  {
                    paddingLeft: 26 + depth * 14,
                    '--indent': `${Math.max(0, depth - 1) * 14}px`,
                  } as React.CSSProperties
                }
                title={pr.title}
                onClick={() => {
                  useRepos.getState().setView(path, { kind: 'prs' });
                  onNavigate?.();
                }}
              >
                <span className={`pr-dot ${pr.review}`} />
                <span className="side-label">
                  <span className="faint">#{pr.number}</span> {pr.title}
                </span>
              </button>
            ))}
          </Section>
        )}

        {shows('issues') && openIssues?.supported && openIssues.items.length > 0 && (
          <Section
            id="issues"
            title={t('issues.sidebar')}
            icon={<CircleDot size={14} />}
            count={openIssues.total}
            forced={false}
          >
            {openIssues.items.slice(0, 10).map((issue) => (
              <button
                key={issue.number}
                type="button"
                className="side-item"
                style={{ paddingLeft: 26 }}
                title={issue.title}
                onClick={() => {
                  const issues = useIssues.getState();
                  issues.patch(path, { tab: 'issues' });
                  issues.select(path, issue.number);
                  useRepos.getState().setView(path, { kind: 'issues' });
                  onNavigate?.();
                }}
                onContextMenu={(e) => issueMenu(e, path, issue, t)}
              >
                <span className="issue-dot" />
                <span className="side-label">
                  <span className="faint">#{issue.number}</span> {issue.title}
                </span>
              </button>
            ))}
          </Section>
        )}

        {shows('submodules') && <SubmodulesSection path={path} />}

        {shows('tags') && (
          <Section
            id="tags"
            title={t('repo.sidebar.tags')}
            icon={<Tag size={14} />}
            count={tags.length}
            forced={forced}
            defaultOpen={false}
            action={{
              icon: <ArrowUpDown size={14} />,
              title: t('repo.sidebar.tagSort.title'),
              onClick: (e) =>
                openMenuBelow(e.currentTarget, [
                  `#${t('repo.sidebar.tagSort.title')}`,
                  ...TAG_SORTS.map((mode) => ({
                    label: t(`repo.sidebar.tagSort.${mode}`),
                    icon: tagSort === mode ? <Check size={15} /> : undefined,
                    onClick: () => useSettings.getState().set({ tagSort: mode }),
                  })),
                ]),
            }}
          >
            {sortedTags.map((ref) => (
              <RefItem
                key={ref.name}
                refInfo={ref}
                label={ref.shorthand}
                path={path}
                depth={0}
                onSelect={select}
              />
            ))}
          </Section>
        )}

        {shows('stashes') && (
          <Section
            id="stashes"
            title={t('repo.sidebar.stashes')}
            icon={<Archive size={14} />}
            count={repo.stashes.length}
            forced={false}
          >
            {repo.stashes.map((stash) => (
              <StashItem key={stash.id} stash={stash} path={path} onSelect={select} />
            ))}
          </Section>
        )}
      </div>
    </div>
  );
});

/** Modes de tri des tags, dans l'ordre du menu. */
const TAG_SORTS: TagSort[] = ['version', 'name-asc', 'name-desc', 'date'];

// Sections repliées, mémorisées pour toute la session (tous dépôts confondus).
const closedSections = new Set<string>(['tags']);

function Section({
  id,
  title,
  icon,
  count,
  children,
  forced,
  defaultOpen = true,
  action,
}: {
  id: SidebarSection;
  title: string;
  icon: ReactNode;
  count: number;
  children: ReactNode;
  forced: boolean;
  defaultOpen?: boolean;
  action?: { icon: ReactNode; title: string; onClick: (e: React.MouseEvent<HTMLElement>) => void };
}) {
  const t = useT();
  const [open, setOpen] = useState(() =>
    defaultOpen ? !closedSections.has(id) : closedSections.has(`+${id}`),
  );
  const shown = open || (forced && count > 0);
  const toggle = () => {
    setOpen(!open);
    if (defaultOpen) {
      if (open) closedSections.add(id);
      else closedSections.delete(id);
    } else if (open) closedSections.delete(`+${id}`);
    else closedSections.add(`+${id}`);
  };
  return (
    <div className="side-section">
      <div
        className="side-header"
        onClick={toggle}
        onContextMenu={(e) => openMenu(e, sectionMenu(id, t))}
      >
        <ChevronRight size={13} className={`chevron${shown ? ' open' : ''}`} />
        {icon}
        <span className="side-title">{title}</span>
        <span className="side-count">{count}</span>
        {action && (
          <button
            type="button"
            className="icon-btn small side-action"
            title={action.title}
            onClick={(e) => {
              e.stopPropagation();
              action.onClick(e);
            }}
          >
            {action.icon}
          </button>
        )}
      </div>
      <AnimatePresence initial={false}>
        {shown && (
          <motion.div
            className="side-content"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
          >
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Tree({
  nodes,
  path,
  onSelect,
  depth = 0,
  forced,
}: {
  nodes: TreeNode[];
  path: string;
  onSelect: (id: string) => void;
  depth?: number;
  forced: boolean;
}) {
  return (
    <>
      {nodes.map((node) =>
        node.ref ? (
          <RefItem
            key={node.key}
            refInfo={node.ref}
            label={node.name}
            path={path}
            depth={depth}
            onSelect={onSelect}
          />
        ) : (
          <Folderish
            key={node.key}
            name={node.name}
            icon={<Folder size={13} />}
            depth={depth}
            forced={forced}
          >
            <Tree
              nodes={node.children}
              path={path}
              onSelect={onSelect}
              depth={depth + 1}
              forced={forced}
            />
          </Folderish>
        ),
      )}
    </>
  );
}

function Folderish({
  name,
  icon,
  depth,
  forced,
  defaultOpen = true,
  onContextMenu,
  children,
}: {
  name: string;
  icon: ReactNode;
  depth: number;
  forced: boolean;
  defaultOpen?: boolean;
  onContextMenu?: (e: React.MouseEvent) => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const shown = open || forced;
  return (
    <>
      <button
        type="button"
        className="side-item folder"
        style={{ paddingLeft: 12 + depth * 14 }}
        onClick={() => setOpen(!open)}
        onContextMenu={onContextMenu}
      >
        <ChevronRight size={12} className={`chevron${shown ? ' open' : ''}`} />
        {icon}
        <span className="side-label">{name}</span>
      </button>
      {shown && children}
    </>
  );
}

function RefItem({
  refInfo: ref,
  label,
  path,
  depth,
  onSelect,
}: {
  refInfo: RefInfo;
  label: string;
  path: string;
  depth: number;
  onSelect: (id: string) => void;
}) {
  const t = useT();
  const selected = useRepos((s) => {
    const sel = s.repos[path]?.selection;
    return sel?.kind === 'commit' && sel.id === ref.target;
  });
  // Branche protégée (paramètres du dépôt › Branches) : cadenas.
  const locked = useProtected(path, ref.kind === 'tag' ? null : ref.name);
  // Branche extraite dans un autre worktree : on ne peut pas l'y extraire ici.
  const elsewhere = useBranchWorktree(path, ref.kind === 'local' ? ref.shorthand : '');
  // Branche distante fusionnée (option) ; PR de l'hébergeur pour celles du remote principal.
  const remoteMarks = useSettings((s) => s.remoteMergeMarks) && ref.kind === 'remote';
  const main = useRepos((s) => mainRemote(s.repos[path]?.info?.remotes ?? [])?.name);
  const prBranch =
    remoteMarks && main && ref.shorthand.startsWith(`${main}/`)
      ? ref.shorthand.slice(main.length + 1)
      : null;
  const icon =
    ref.kind === 'tag' ? (
      <Tag size={13} />
    ) : ref.isHead ? (
      <Check size={13} />
    ) : (
      <GitBranch size={13} />
    );
  return (
    <button
      type="button"
      className={`side-item${ref.isHead ? ' head' : ''}${selected ? ' selected' : ''}`}
      style={{ paddingLeft: 26 + depth * 14 }}
      title={`${ref.shorthand}${ref.upstream ? ` → ${ref.upstream}` : ''}${ref.upstreamGone ? ` (${t('repo.sidebar.upstreamGoneShort')})` : ''}\n${t('repo.sidebar.doubleClickCheckout')}`}
      onClick={() => onSelect(ref.target)}
      onDoubleClick={() => void git.checkoutRef(path, ref)}
      onContextMenu={(e) => openMenu(e, refMenu(path, ref))}
    >
      <span className="side-icon">{icon}</span>
      <span className="side-label">{label}</span>
      {locked && (
        <span className="side-lock" title={t('repoSettings.protection.badge')}>
          <Lock size={11} />
        </span>
      )}
      {elsewhere && (
        <span className="side-worktree" title={t('worktrees.elsewhere', { path: elsewhere })}>
          <FolderTree size={11} />
        </span>
      )}
      {/* Branche suivie supprimée sur le serveur : avertissement bien visible. */}
      {ref.upstreamGone && <GoneMark path={path} branch={ref.shorthand} upstream={ref.upstream} />}
      {remoteMarks && <RemoteMergedMark path={path} branch={ref.shorthand} prBranch={prBranch} />}
      {ref.ahead > 0 && (
        <span className="side-track ahead" title={t('repo.sidebar.toPush', { count: ref.ahead })}>
          <ArrowUp size={11} />
          <span className="badge-num">{ref.ahead}</span>
        </span>
      )}
      {ref.behind > 0 && (
        <span className="side-track behind" title={t('repo.sidebar.toPull', { count: ref.behind })}>
          <ArrowDown size={11} />
          <span className="badge-num">{ref.behind}</span>
        </span>
      )}
    </button>
  );
}

function StashItem({
  stash,
  path,
  onSelect,
}: {
  stash: StashInfo;
  path: string;
  onSelect: (id: string) => void;
}) {
  const t = useT();
  return (
    <button
      type="button"
      className="side-item"
      style={{ paddingLeft: 26 }}
      title={`${stash.message}\n${t('repo.sidebar.doubleClickApply')}`}
      onClick={() => onSelect(stash.id)}
      onDoubleClick={() => void git.stashApply(path, stash.index, false)}
      onContextMenu={(e) =>
        openMenu(e, [
          {
            label: t('repo.sidebar.stashApply'),
            onClick: () => void git.stashApply(path, stash.index, false),
          },
          {
            label: t('repo.sidebar.stashPop'),
            onClick: () => void git.stashApply(path, stash.index, true),
          },
          '-',
          {
            label: t('repo.sidebar.stashDrop'),
            icon: <Trash2 size={15} />,
            danger: true,
            onClick: () => git.stashDrop(path, stash.index, stash.message),
          },
        ])
      }
    >
      <span className="side-icon">
        <Archive size={13} />
      </span>
      <span className="side-label">{stash.message}</span>
    </button>
  );
}
