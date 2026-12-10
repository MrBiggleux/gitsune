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
  Eraser,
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
  Star,
} from 'lucide-react';
import {
  memo,
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useChunks } from '../../hooks/useChunks';
import { useT } from '../../i18n';
import type { SidebarSection } from '../../lib/sidebarSections';
import { git, mainRemote } from '../../lib/actions';
import { absoluteTime, relativeTime } from '../../lib/format';
import { groupStacks } from '../../lib/prStacks';
import { sortTags, type TagSort } from '../../lib/refSort';
import { buildTree, prefixKeys, visibleRows, type TreeNode } from '../../lib/refTree';
import type { RefInfo, StashInfo } from '../../lib/types';
import { useIssues } from '../../store/issues';
import { formatShortcut } from '../../lib/shortcuts';
import { requestTogglePanel } from '../../store/layout';
import { useRepos } from '../../store/repos';
import { useShallow } from 'zustand/react/shallow';
import { issueMenu } from './issueTools';
import { useSettings } from '../../store/settings';
import { useUi } from '../../store/ui';
import { openMenu, openMenuBelow, type MenuItem } from '../Menu';
import { refMenu, remoteMenu } from './refMenu';
import { SubmodulesSection } from './SubmodulesSection';
import { WorktreesSection } from './WorktreesSection';
import { useBranchWorktree } from '../../store/worktrees';
import { sectionMenu } from './sidebarMenu';
import { compareItems } from './compareMenu';
import { GoneMark, RemoteMergedMark } from './GoneMark';
import { refreshMergeStates, refreshRemoteMergeStates } from '../../store/mergeStates';
import {
  useHiddenCount,
  useProtected,
  useRepoSettings,
  useVisibleRefs,
} from '../../store/repoSettings';

/**
 * Accès rapide aux modifications en cours : sélectionne la ligne « Modifications en cours »
 * du graphe et affiche le panneau Staging / Commit (comme Ctrl+Maj+M).
 */
const ChangesEntry = memo(function ChangesEntry({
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
});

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
  // Filtre transmis par `SidebarFilter` (en transition, voir ce composant).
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
  // La liste suit le filtre quand React a le temps (des milliers de branches et de tags) :
  // `filter` n'arrive qu'en transition.
  const refs = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return visible.filter((r) => !q || r.shorthand.toLowerCase().includes(q));
  }, [visible, filter]);
  const tagSort = useSettings((s) => s.tagSort);
  // Arbres et tri des tags : recalculés seulement quand les références changent (pas à
  // chaque rendu de la barre latérale, sections repliées comprises).
  const remoteNames = repo?.info?.remotes;
  const trees = useMemo(() => {
    const locals = refs.filter((r) => r.kind === 'local');
    const remoteRefs = refs.filter((r) => r.kind === 'remote' && !r.shorthand.endsWith('/HEAD'));
    const tags = refs.filter((r) => r.kind === 'tag');
    // Un dossier par remote (le principal ouvert, les autres repliés), ses branches dessous.
    const main = mainRemote(remoteNames ?? [])?.name;
    const remoteTree: TreeNode[] = (remoteNames ?? []).map((r) => ({
      name: r.name,
      key: `remote:${r.name}`,
      remote: r.name,
      defaultOpen: r.name === main,
      children: prefixKeys(
        buildTree(
          remoteRefs.filter((ref) => ref.shorthand.startsWith(`${r.name}/`)),
          1,
        ),
        `${r.name}/`,
      ),
    }));
    return { locals, localTree: buildTree(locals), remoteRefs, remoteTree, tags };
  }, [refs, remoteNames]);
  const tagNodes = useMemo(
    () =>
      sortTags(trees.tags, tagSort).map((ref): TreeNode => ({
        name: ref.shorthand,
        key: ref.name,
        ref,
        children: [],
      })),
    [trees.tags, tagSort],
  );
  // Fonction stable : les lignes (`memo`) ne se redessinent pas à chaque rendu de la barre.
  const navigate = useRef(onNavigate);
  useEffect(() => {
    navigate.current = onNavigate;
  });
  const select = useCallback(
    (id: string) => {
      useRepos.getState().select(path, { kind: 'commit', id });
      navigate.current?.();
    },
    [path],
  );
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

  return (
    <div className="sidebar">
      {/* Épinglée en tête, hors de la zone qui défile : toujours à portée de clic. */}
      <ChangesEntry path={path} changes={repo.info.changes} onNavigate={onNavigate} />
      {filterable && <SidebarFilter onFilter={setFilter} />}
      <div className="sidebar-scroll">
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
            menuItems={[
              {
                label: t('dialogs.prune.menu'),
                icon: <Eraser size={15} />,
                onClick: () => useUi.getState().open({ kind: 'prune-branches', path }),
              },
            ]}
            action={{
              icon: <Plus size={14} />,
              title: t('repo.sidebar.newBranch'),
              inMenu: true,
              onClick: () =>
                useUi.getState().open({
                  kind: 'branch',
                  path,
                  from: repo.info!.head.commit ?? 'HEAD',
                  fromLabel: repo.info!.head.branch ?? 'HEAD',
                }),
            }}
          >
            <RefTree
              nodes={trees.localTree}
              path={path}
              onSelect={select}
              forced={forced}
              reset={filter}
            />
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
              inMenu: true,
              onClick: () => useUi.getState().open({ kind: 'remote', path }),
            }}
          >
            <RefTree
              nodes={trees.remoteTree}
              path={path}
              onSelect={select}
              forced={forced}
              reset={filter}
            />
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
            <RefTree
              nodes={tagNodes}
              path={path}
              onSelect={select}
              forced={forced}
              reset={filter}
            />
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
  menuItems,
}: {
  id: SidebarSection;
  title: string;
  icon: ReactNode;
  count: number;
  children: ReactNode;
  forced: boolean;
  defaultOpen?: boolean;
  /** Bouton du titre ; `inMenu` : repris en tête du clic droit sur le titre. */
  action?: {
    icon: ReactNode;
    title: string;
    onClick: (e: React.MouseEvent<HTMLElement>) => void;
    inMenu?: boolean;
  };
  /** Commandes de plus dans le menu du titre (clic droit). */
  menuItems?: MenuItem[];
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
        onContextMenu={(e) =>
          openMenu(e, [
            action?.inMenu && {
              label: `${action.title}…`,
              icon: action.icon,
              onClick: () => action.onClick(e),
            },
            ...(menuItems ?? []),
            (action?.inMenu || !!menuItems?.length) && '-',
            ...sectionMenu(id, t),
          ])
        }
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

/**
 * Branches ou tags d'une section, à plat (dossiers d'après les « / » des noms). Seules les
 * lignes visibles sont montées, par tranches (`useChunks`) : la première lettre tapée
 * dans le filtre (toutes les sections ouvertes) ne monte plus des milliers de lignes d'un
 * coup. `reset` (le filtre) : on repart d'une tranche quand il change.
 */
const RefTree = memo(function RefTree({
  nodes,
  path,
  onSelect,
  forced,
  reset,
}: {
  nodes: TreeNode[];
  path: string;
  onSelect: (id: string) => void;
  forced: boolean;
  reset: string;
}) {
  // Dossiers repliés ou dépliés par rapport à leur état par défaut.
  const [toggled, setToggled] = useState<ReadonlySet<string>>(() => new Set());
  const rows = useMemo(() => visibleRows(nodes, toggled, forced), [nodes, toggled, forced]);
  const { limit, more, sentinel } = useChunks(rows.length, reset);
  const toggle = useCallback(
    (key: string) =>
      setToggled((previous) => {
        const next = new Set(previous);
        if (!next.delete(key)) next.add(key);
        return next;
      }),
    [],
  );
  return (
    <>
      {rows
        .slice(0, limit)
        .map(({ node, depth, open }) =>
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
            <FolderRow
              key={node.key}
              node={node}
              depth={depth}
              open={open}
              path={path}
              onToggle={toggle}
            />
          ),
        )}
      {more && <div ref={sentinel} className="side-more" aria-hidden />}
    </>
  );
});

const FolderRow = memo(function FolderRow({
  node,
  depth,
  open,
  path,
  onToggle,
}: {
  node: TreeNode;
  depth: number;
  open: boolean;
  path: string;
  onToggle: (key: string) => void;
}) {
  const t = useT();
  const remote = node.remote;
  // Étoile du remote principal, s'il y a le choix (sélecteur étroit : un booléen).
  const main = useRepos((s) => {
    const remotes = s.repos[path]?.info?.remotes ?? [];
    return !!remote && remotes.length > 1 && mainRemote(remotes)?.name === remote;
  });
  return (
    <button
      type="button"
      className="side-item folder"
      style={{ paddingLeft: 12 + depth * 14 }}
      onClick={() => onToggle(node.key)}
      onContextMenu={remote ? (e) => openMenu(e, remoteMenu(path, remote)) : undefined}
    >
      <ChevronRight size={12} className={`chevron${open ? ' open' : ''}`} />
      {remote ? <Cloud size={13} /> : <Folder size={13} />}
      <span className="side-label">{node.name}</span>
      {main && (
        <span className="primary-remote-mark" title={t('repo.primaryRemote.title')}>
          <Star size={11} />
        </span>
      )}
    </button>
  );
});

/** Branche ou tag (`memo` : redessiné seulement si sa référence ou sa sélection change). */
const RefItem = memo(function RefItem({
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
});

const StashItem = memo(function StashItem({
  stash,
  path,
  onSelect,
}: {
  stash: StashInfo;
  path: string;
  onSelect: (id: string) => void;
}) {
  const t = useT();
  // Stash affiché dans le détail : marqué comme une branche choisie (plusieurs stashes
  // portent souvent le même message, « temp » ou « wip »).
  const selected = useRepos((s) => {
    const sel = s.repos[path]?.selection;
    return sel?.kind === 'commit' && sel.id === stash.id;
  });
  return (
    <button
      type="button"
      className={`side-item stash-item${selected ? ' selected' : ''}`}
      style={{ paddingLeft: 26 }}
      aria-current={selected || undefined}
      title={`${stash.message}\nstash@{${stash.index}} · ${absoluteTime(stash.time)}\n${t('repo.sidebar.doubleClickApply')}`}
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
          ...compareItems(path, `stash@{${stash.index}}`),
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
      {/* Distingue les stashes de même message : leur âge et leur numéro. */}
      <span className="stash-meta">
        {relativeTime(stash.time)} · #{stash.index}
      </span>
    </button>
  );
});

/**
 * Filtre des branches et des tags, en haut de la barre latérale.
 *
 * Astuce React : le texte tapé reste dans ce petit composant (une frappe ne redessine que
 * lui) ; la barre latérale reçoit le filtre par `startTransition`, un rendu « non urgent »
 * que React abandonne si une autre touche arrive. Le caractère s'affiche donc tout de
 * suite, même avec des milliers de branches ou sans carte graphique.
 */
function SidebarFilter({ onFilter }: { onFilter: (filter: string) => void }) {
  const t = useT();
  const [text, setText] = useState('');
  const change = (value: string) => {
    setText(value);
    startTransition(() => onFilter(value));
  };
  return (
    <div className="sidebar-filter">
      <Search size={14} />
      <input
        className="sidebar-filter-input"
        placeholder={t('repo.sidebar.filter')}
        value={text}
        onChange={(e) => change(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && change('')}
      />
    </div>
  );
}
