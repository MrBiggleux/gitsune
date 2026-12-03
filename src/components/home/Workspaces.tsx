import { RepoIconGlyph } from '../RepoIcon';
import { useRepoIcon } from '../../store/repoIcons';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  Copy,
  Folder,
  FolderGit2,
  FolderOpen,
  FolderPlus,
  FolderSearch,
  Layers,
  MoreHorizontal,
  PackageOpen,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useChunks } from '../../hooks/useChunks';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { openInSystem, openRepo } from '../../lib/open';
import type { WorkspaceRepo } from '../../lib/types';
import {
  buildWorkspaceTree,
  filterWorkspaceRepos,
  visibleWorkspaceRows,
  type WsDir,
  type WsNode,
} from '../../lib/workspaceTree';
import { repoName, useRecent } from '../../store/recent';
import { matchesLabels, useRepoLabels } from '../../store/repoLabels';
import { useTabs } from '../../store/tabs';
import { notify } from '../../store/toasts';
import { confirm } from '../../store/ui';
import { useWorkspaces, type Workspace } from '../../store/workspaces';
import { useAiEnabled } from '../../store/assist';
import { openDeployments, useDeployments } from '../../store/deployments';
import { openMenu, openMenuBelow, type MenuItem } from '../Menu';
import { LabelChips } from '../RepoLabels';
import { homeRepoMenu } from './repoMenu';
import { Spinner } from '../ui';

/** Choisit un dossier et l'ajoute comme espace de travail. */
export async function addWorkspace(title: string) {
  const path = await backend.pickFolder(title);
  if (path) await useWorkspaces.getState().add(path);
}

/**
 * Espaces de travail sur l'accueil : chaque dossier ajouté liste ses dépôts selon leur
 * arborescence (dossiers repliables), avec branche et changements de chaque dépôt.
 */
export function Workspaces() {
  const t = useT();
  const workspaces = useWorkspaces((s) => s.workspaces);
  const aiEnabled = useAiEnabled();
  const [filter, setFilter] = useState('');
  // Filtrer des centaines de dépôts suit la frappe sans la ralentir.
  const deferredFilter = useDeferredValue(filter);

  // Premier affichage : parcours des espaces pas encore parcourus dans cette session.
  useEffect(() => {
    const { scans, scan } = useWorkspaces.getState();
    for (const w of useWorkspaces.getState().workspaces) {
      if (!scans[w.path]) void scan(w.path);
    }
  }, [workspaces.length]);

  return (
    <section className="home-card workspaces-card">
      <header className="home-card-header workspaces-header">
        <h2>{t('workspaces.title')}</h2>
        {workspaces.length > 0 && (
          <label className="ws-filter">
            <Search size={13} />
            <input
              placeholder={t('workspaces.filter')}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && setFilter('')}
            />
          </label>
        )}
        <span className="ws-header-actions">
          {aiEnabled && workspaces.length > 0 && <DeploymentsButton />}
          {workspaces.length > 0 && (
            <button
              type="button"
              className="icon-btn small"
              title={t('workspaces.refreshAll')}
              onClick={() => void useWorkspaces.getState().scan()}
            >
              <RefreshCw size={14} />
            </button>
          )}
          <button
            type="button"
            className="btn small"
            onClick={() => void addWorkspace(t('workspaces.pickTitle'))}
          >
            <FolderPlus size={14} /> {t('workspaces.add')}
          </button>
        </span>
      </header>

      {workspaces.length === 0 ? (
        <div className="ws-empty">
          <FolderSearch size={28} />
          <div>
            <strong>{t('workspaces.empty')}</strong>
            <p>{t('workspaces.emptyHint')}</p>
          </div>
        </div>
      ) : (
        <div className="ws-list">
          {workspaces.map((w) => (
            <WorkspaceBlock key={w.path} workspace={w} filter={deferredFilter} />
          ))}
        </div>
      )}
    </section>
  );
}

/**
 * Bouton « Déploiements », avec une pastille quand des dépôts ont des changements en
 * attente (dépôt cloné ou créé dans un espace couvert par une règle, par exemple). Rien
 * n'est appliqué d'office : la pastille ouvre la vue, sur une source qui a du travail.
 */
function DeploymentsButton() {
  const t = useT();
  // Astuce React : sélecteur étroit, le bouton ne se redessine que si le nombre change.
  const pending = useDeployments((s) => s.pending?.repos ?? 0);
  const hint = pending
    ? `${t('deployments.openHint')}\n${t('deployments.pendingBadge', { count: pending })}`
    : t('deployments.openHint');
  return (
    <button
      type="button"
      className="btn small ghost"
      title={hint}
      onClick={() => openDeployments(undefined, { pendingFirst: pending > 0 })}
    >
      <PackageOpen size={14} /> {t('deployments.title')}
      {pending > 0 && (
        <span
          className="badge warn ws-pending"
          aria-label={t('deployments.pendingBadge', { count: pending })}
        >
          {pending}
        </span>
      )}
    </button>
  );
}

function WorkspaceBlock({ workspace, filter }: { workspace: Workspace; filter: string }) {
  const t = useT();
  const aiEnabled = useAiEnabled();
  const state = useWorkspaces((s) => s.scans[workspace.path]);
  const toggle = useWorkspaces((s) => s.toggle);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const repos = useMemo(() => state?.scan?.repos ?? [], [state?.scan]);
  // Filtre par étiquettes de l'accueil (en plus du texte).
  const labelFilter = useRepoLabels((s) => s.homeFilter);
  const assignments = useRepoLabels((s) => s.assignments);
  // Le filtre trouve aussi un dépôt par le nom donné à son onglet.
  const aliases = useTabs((s) => s.aliases);
  const filtering = !!filter.trim() || labelFilter.length > 0;
  const filtered = useMemo(
    () =>
      filterWorkspaceRepos(repos, filter, aliases).filter((r) =>
        matchesLabels(assignments, r.path, labelFilter),
      ),
    [repos, filter, aliases, assignments, labelFilter],
  );
  const tree = useMemo(() => buildWorkspaceTree(filtered), [filtered]);
  // Avec un filtre, tout est déplié pour montrer les résultats.
  const rows = useMemo(
    () => visibleWorkspaceRows(tree, filtering ? new Set() : collapsed),
    [tree, collapsed, filtering],
  );
  const open = !workspace.collapsed || filtering;
  const name = repoName(workspace.path);

  // Espace demandé par la Jump List : amené à l'écran et brièvement mis en évidence.
  // Astuce React : le sélecteur renvoie un nombre ; les autres espaces ne se redessinent pas.
  const revealedAt = useWorkspaces((s) =>
    s.revealed?.path === workspace.path ? s.revealed.at : 0,
  );
  const blockRef = useRef<HTMLDivElement>(null);
  const [fresh, setFresh] = useState(false);
  // Astuce React : l'état dérivé d'une nouvelle demande se pose pendant le rendu (pas dans un
  // effet, qui provoquerait un second rendu en cascade) ; l'effet ne touche qu'au DOM et au store.
  const [shownAt, setShownAt] = useState(0);
  if (revealedAt && revealedAt !== shownAt) {
    setShownAt(revealedAt);
    setFresh(true);
  }
  useEffect(() => {
    if (!revealedAt) return;
    blockRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    // Demande traitée : l'accueil ne défilera plus à son prochain affichage.
    useWorkspaces.setState({ revealed: null });
  }, [revealedAt]);
  useEffect(() => {
    if (!fresh) return;
    const timer = setTimeout(() => setFresh(false), 1600);
    return () => clearTimeout(timer);
  }, [fresh]);

  // Fonction stable : les lignes de dossier (`memo`) ne se redessinent pas pour rien.
  const toggleDir = useCallback(
    (path: string) =>
      setCollapsed((c) => {
        const next = new Set(c);
        if (next.has(path)) next.delete(path);
        else next.add(path);
        return next;
      }),
    [],
  );
  // 1 300 dépôts clonés d'une organisation : lignes montées par tranches, et pas
  // d'animation de hauteur au-delà d'une centaine (mesure de toutes les lignes).
  const { limit, more, sentinel } = useChunks(rows.length, `${filter}|${labelFilter.join(',')}`);
  const animated = rows.length <= 100;
  const allDirs = (nodes: WsNode[]): string[] =>
    nodes.flatMap((n) => (n.kind === 'dir' ? [n.path, ...allDirs(n.children)] : []));

  const workspaceMenu: MenuItem[] = [
    `#${workspace.path}`,
    {
      label: t('workspaces.refresh'),
      icon: <RefreshCw size={15} />,
      onClick: () => void useWorkspaces.getState().scan(workspace.path),
    },
    ...(aiEnabled
      ? [
          {
            label: t('deployments.open'),
            icon: <PackageOpen size={15} />,
            onClick: () => openDeployments(workspace.path),
          },
        ]
      : []),
    {
      label: t('workspaces.openFolder'),
      icon: <FolderOpen size={15} />,
      onClick: () => void openInSystem(workspace.path),
    },
    {
      label: t('workspaces.copyPath'),
      icon: <Copy size={15} />,
      onClick: () => copyPath(workspace.path, t('workspaces.copied')),
    },
    '-',
    { label: t('workspaces.expandAll'), onClick: () => setCollapsed(new Set()) },
    { label: t('workspaces.collapseAll'), onClick: () => setCollapsed(new Set(allDirs(tree))) },
    '-',
    {
      label: t('workspaces.remove'),
      icon: <Trash2 size={15} />,
      danger: true,
      onClick: () =>
        confirm({
          title: t('workspaces.removeTitle', { name }),
          message: t('workspaces.removeMessage'),
          confirm: t('common.remove'),
          danger: true,
          onConfirm: () => useWorkspaces.getState().remove(workspace.path),
        }),
    },
  ];

  if (filtering && !filtered.length) return null;

  return (
    <div ref={blockRef} className={`ws-block${fresh ? ' fresh' : ''}`}>
      <div
        className="ws-root"
        onClick={() => toggle(workspace.path)}
        onContextMenu={(e) => openMenu(e, workspaceMenu)}
        title={workspace.path}
      >
        <ChevronRight size={14} className={`chevron${open ? ' open' : ''}`} />
        <FolderGit2 size={16} className="ws-root-icon" />
        <span className="ws-root-name">{name}</span>
        <span className="ws-root-path faint">{workspace.path}</span>
        <span className="grow" />
        {state?.loading ? (
          <span className="ws-scanning">
            <Spinner size={12} /> {t('workspaces.scanning')}
          </span>
        ) : (
          state?.scan && (
            <span className="badge">{t('workspaces.repos', { count: repos.length })}</span>
          )
        )}
        <button
          type="button"
          className="icon-btn small"
          onClick={(e) => {
            e.stopPropagation();
            openMenuBelow(e.currentTarget, workspaceMenu);
          }}
        >
          <MoreHorizontal size={15} />
        </button>
      </div>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            className="ws-tree"
            initial={animated ? { height: 0, opacity: 0 } : false}
            animate={{ height: 'auto', opacity: 1 }}
            exit={animated ? { height: 0, opacity: 0 } : undefined}
            transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
          >
            {state?.error && <div className="ws-error">{state.error}</div>}
            {state?.scan?.truncated && (
              <div className="ws-error">{t('workspaces.truncated', { count: repos.length })}</div>
            )}
            {rows
              .slice(0, limit)
              .map(({ node, depth }) =>
                node.kind === 'dir' ? (
                  <DirRow
                    key={`d:${node.path}`}
                    dir={node}
                    depth={depth}
                    root={workspace.path}
                    collapsed={!filtering && collapsed.has(node.path)}
                    onToggle={toggleDir}
                  />
                ) : (
                  <RepoRow
                    key={node.repo.path}
                    repo={node.repo}
                    name={node.name || name}
                    depth={depth}
                  />
                ),
              )}
            {more && <div ref={sentinel} className="list-more" aria-hidden />}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

const copyPath = (path: string, done: string) => {
  void navigator.clipboard.writeText(path);
  notify.info(done);
};

const DirRow = memo(function DirRow({
  dir,
  depth,
  root,
  collapsed,
  onToggle,
}: {
  dir: WsDir;
  depth: number;
  root: string;
  collapsed: boolean;
  onToggle: (path: string) => void;
}) {
  const t = useT();
  const full = `${root}/${dir.path}`;
  return (
    <div
      className="ws-row dir"
      style={{ paddingLeft: 14 + depth * 18 }}
      onClick={() => onToggle(dir.path)}
      onContextMenu={(e) =>
        openMenu(e, [
          `#${dir.path}`,
          {
            label: t('workspaces.openAll', { count: dir.repos.length }),
            icon: <Layers size={15} />,
            onClick: () => void openAllInGroup(dir),
          },
          {
            label: t('workspaces.openFolder'),
            icon: <FolderOpen size={15} />,
            onClick: () => void openInSystem(full),
          },
          {
            label: t('workspaces.copyPath'),
            icon: <Copy size={15} />,
            onClick: () => copyPath(full, t('workspaces.copied')),
          },
        ])
      }
    >
      <ChevronRight size={13} className={`chevron${collapsed ? '' : ' open'}`} />
      {collapsed ? (
        <Folder size={15} className="ws-folder" />
      ) : (
        <FolderOpen size={15} className="ws-folder" />
      )}
      <span className="ws-name">{dir.name}</span>
      <span className="ws-count">{dir.repos.length}</span>
    </div>
  );
});

// Mémoïsée, avec son propre sélecteur : le résumé d'un dépôt arrivé (par lots de 40 au
// démarrage) ne redessine que sa ligne, pas tout l'espace de travail.
const RepoRow = memo(function RepoRow({
  repo,
  name,
  depth,
}: {
  repo: WorkspaceRepo;
  name: string;
  depth: number;
}) {
  const t = useT();
  const summary = useWorkspaces((s) => s.summaries[repo.path]);
  const opened = useTabs((s) => s.tabs.some((tab) => tab.path === repo.path));
  // Nom donné en renommant l'onglet du dépôt, à la place de celui du dossier.
  const alias = useTabs((s) => s.aliases[repo.path]);
  const icon = useRepoIcon(repo.path);
  const problem = summary?.problem ?? (summary?.exists === false ? 'missing' : null);
  return (
    <div
      className="ws-row ws-repo"
      style={{ paddingLeft: 14 + depth * 18 + 17 }}
      onClick={() => void openRepo(repo.path)}
      onContextMenu={(e) => {
        const recent = useRecent.getState().repos.find((r) => r.path === repo.path);
        openMenu(
          e,
          homeRepoMenu({
            path: repo.path,
            name: name || repo.relative,
            branch: summary?.branch,
            hosted: summary?.hosted,
            missing: problem === 'missing' || problem === 'denied',
            pinned: !!recent?.pinned,
            inRecents: false,
          }),
        );
      }}
      title={
        alias
          ? `${repo.path}\n${t('app.tabs.realName', { name: name || repo.relative })}`
          : repo.path
      }
    >
      {icon ? (
        <RepoIconGlyph icon={icon} size={15} className="ws-repo-icon" />
      ) : (
        <FolderGit2 size={15} className="ws-repo-icon" />
      )}
      <span className={`ws-name${alias ? ' renamed' : ''}`}>
        {alias ?? (name || t('workspaces.rootRepo'))}
      </span>
      {opened && <span className="ws-open-dot" />}
      <LabelChips path={repo.path} />
      <span className="grow" />
      {problem && (
        <span className="badge error" title={t(`common.repoProblemHint.${problem}`)}>
          {t(`common.repoProblem.${problem}`)}
        </span>
      )}
      {summary?.branch && <span className="ws-branch mono">{summary.branch}</span>}
      {!!summary?.changes && (
        <span className="badge warn" title={t('workspaces.changes', { count: summary.changes })}>
          {summary.changes}
        </span>
      )}
      {!!summary?.ahead && (
        <span className="ws-track">
          <ArrowUp size={11} />
          {summary.ahead}
        </span>
      )}
      {!!summary?.behind && (
        <span className="ws-track">
          <ArrowDown size={11} />
          {summary.behind}
        </span>
      )}
    </div>
  );
});

/** Ouvre tous les dépôts d'un dossier, réunis dans un groupe d'onglets du nom du dossier. */
async function openAllInGroup(dir: WsDir) {
  const ids: number[] = [];
  for (const repo of dir.repos) {
    if (await openRepo(repo.path)) {
      const tab = useTabs.getState().tabs.find((t) => t.path === repo.path);
      if (tab && !tab.groupId) ids.push(tab.id);
    }
  }
  if (ids.length) useTabs.getState().createGroup(ids, dir.name.split('/').pop() ?? dir.name);
}
