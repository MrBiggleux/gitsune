import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CircleMinus,
  CirclePlus,
  FileText,
  Folder,
  FolderGit2,
  FolderOpen,
  Folders,
  HardDrive,
  ListTree,
  Minus,
  PackageOpen,
  Plus,
  RotateCcw,
  Search,
  Table2,
  TriangleAlert,
  Users,
  Wand2,
  Webhook,
} from 'lucide-react';
import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { useT } from '../../i18n';
import { describeError } from '../../i18n/errors';
import {
  effectiveItems,
  emptyRule,
  exceptionOf,
  isCustomized,
  isIdle,
  itemId,
  planTotals,
  resetRepo,
  setRepoExcluded,
  setRepoItem,
  setWorkspaceItem,
} from '../../lib/deployRules';
import { isBlockTarget } from '../../lib/repoSources';
import { buildWorkspaceTree, type WsDir, type WsNode } from '../../lib/workspaceTree';
import type {
  DeployRule,
  RepoItemKind,
  RepoMode,
  RepoPlan,
  RepoTarget,
  RuleItem,
  SourceView,
  WorkspaceRepo,
} from '../../lib/types';
import { useWidthRef } from '../../hooks/useWidth';
import { useDeployments } from '../../store/deployments';
import { PANELS, useLayout } from '../../store/layout';
import { updateBranchName } from '../../store/repoSources';
import { repoName, useRecent } from '../../store/recent';
import { useSources } from '../../store/sources';
import { useUi } from '../../store/ui';
import { useWorkspaces } from '../../store/workspaces';
import { Select } from '../Select';
import { Splitter } from '../Splitter';
import { Empty, Segmented, Spinner, Switch } from '../ui';

/*
 * Vue « Déploiements » (accueil, à la place de la vue d'ensemble) : règles d'une source
 * partagée par espace de travail. Arbre des espaces et dépôts à gauche, éléments de la
 * sélection au centre (héritage espace → dépôt), plan à droite ; ou matrice dépôts ×
 * éléments. Le moteur garde les règles, calcule le plan et l'applique en un seul lot.
 */

/** Élément proposé par la source, avec son libellé. */
interface Offer extends RuleItem {
  title: string;
  description: string | null;
}

const KIND_ICONS: Record<RepoItemKind, ReactNode> = {
  skill: <Wand2 size={14} />,
  instruction: <FileText size={14} />,
  hooks: <Webhook size={14} />,
};
const KINDS: RepoItemKind[] = ['skill', 'instruction', 'hooks'];

const INSTRUCTION_TARGETS: RepoTarget[] = [
  'agents-md',
  'claude-md',
  'copilot-instructions',
  'copilot-file',
  'claude-local-md',
];

/** Éléments qu'une source peut déployer dans un dépôt (comme la page « Assistants IA »). */
function offersOf(source: SourceView | undefined): Offer[] {
  if (!source) return [];
  const c = source.content;
  return [
    ...c.skills.map((s) => ({
      kind: 'skill' as const,
      item: s.dir,
      title: s.name,
      description: s.description,
    })),
    ...c.instructionItems.map((i) => ({
      kind: 'instruction' as const,
      item: i.name,
      title: i.title,
      description: i.description,
    })),
    ...(c.hooks.length
      ? [{ kind: 'hooks' as const, item: 'hooks', title: c.hooks.join(', '), description: null }]
      : []),
  ];
}

/** Groupe de l'arbre : un espace de travail, ou les dépôts hors espace. */
interface Group {
  /** Racine de l'espace ; `null` : dépôts hors espace (chacun sa propre règle). */
  root: string | null;
  name: string;
  /** Dépôts dans l'ordre de l'arbre (dossiers d'abord, puis par nom). */
  repos: string[];
  /** Dépôts de l'espace (chemins relatifs) ; vide hors espace. */
  entries: WorkspaceRepo[];
  /** Arborescence de l'espace (comme à l'accueil) ; `null` hors espace. */
  tree: WsNode[] | null;
  loading: boolean;
}

type Row =
  | { type: 'group'; group: Group }
  | { type: 'dir'; root: string; dir: WsDir; depth: number; collapsed: boolean }
  | { type: 'repo'; path: string; root: string | null; depth: number };

const ROW_HEIGHT = 30;
/** Retrait d'un niveau de l'arborescence, en px. */
const INDENT = 14;

/** Dépôts d'une arborescence, dans l'ordre affiché. */
const treeRepos = (nodes: WsNode[]): string[] =>
  nodes.flatMap((n) => (n.kind === 'repo' ? [n.repo.path] : treeRepos(n.children)));

/** Clé d'un dossier replié : racine de l'espace et chemin relatif. */
const dirKey = (root: string, dir: WsDir) => `${root}|${dir.path}`;

/** Règle d'une racine (une règle vide si aucune n'est enregistrée). */
function ruleFor(rules: DeployRule[], sourceId: string, root: string): DeployRule {
  return rules.find((r) => r.sourceId === sourceId && r.root === root) ?? emptyRule(sourceId, root);
}

export function Deployments() {
  const t = useT();
  const info = useSources((s) => s.info);
  const sourceId = useDeployments((s) => s.sourceId);
  const layout = useDeployments((s) => s.layout);
  const loaded = useDeployments((s) => s.loaded);
  const workspaces = useWorkspaces((s) => s.workspaces);
  const scans = useWorkspaces((s) => s.scans);
  const recents = useRecent((s) => s.repos);

  const installed = useMemo(() => (info?.sources ?? []).filter((s) => s.current !== null), [info]);
  const source = installed.find((s) => s.id === sourceId);
  const offers = useMemo(() => offersOf(source), [source]);

  // Premier affichage : sources, règles et espaces pas encore parcourus dans la session.
  useEffect(() => {
    if (!useSources.getState().info) void useSources.getState().load();
    void useDeployments.getState().load();
    const { scans: done, scan } = useWorkspaces.getState();
    for (const w of useWorkspaces.getState().workspaces) if (!done[w.path]) void scan(w.path);
  }, []);
  // Source choisie d'office : la première installée.
  useEffect(() => {
    if (installed.length && !installed.some((s) => s.id === sourceId))
      useDeployments.setState({ sourceId: installed[0].id });
  }, [installed, sourceId]);
  // Plan relu quand la source change ou qu'un espace vient d'être parcouru.
  const scanKey = Object.entries(scans)
    .map(([root, s]) => `${root}:${s.scan?.repos.length ?? '-'}`)
    .join('|');
  useEffect(() => {
    if (loaded) void useDeployments.getState().refreshPlan();
  }, [sourceId, scanKey, loaded]);

  // Astuce React : l'arborescence n'est recalculée que si les espaces ou leurs dépôts
  // changent, pas à chaque rendu de la vue.
  const groups = useMemo((): Group[] => {
    const out: Group[] = workspaces.map((w) => {
      const entries = scans[w.path]?.scan?.repos ?? [];
      const tree = buildWorkspaceTree(entries);
      return {
        root: w.path,
        name: repoName(w.path),
        repos: treeRepos(tree),
        entries,
        tree,
        loading: !!scans[w.path]?.loading,
      };
    });
    const inside = new Set(out.flatMap((g) => g.repos));
    const outside = recents
      .map((r) => r.path)
      .filter((p) => !inside.has(p))
      .sort((a, b) => repoName(a).localeCompare(repoName(b), undefined, { sensitivity: 'base' }));
    if (outside.length)
      out.push({
        root: null,
        name: t('deployments.outside'),
        repos: outside,
        entries: [],
        tree: null,
        loading: false,
      });
    return out;
  }, [workspaces, scans, recents, t]);

  if (info && !installed.length) {
    return (
      <div className="deployments">
        <Header />
        <Empty icon={<PackageOpen size={36} />} title={t('deployments.noSource')}>
          <p>{t('deployments.noSourceBody')}</p>
          <button
            type="button"
            className="btn small"
            onClick={() => useUi.getState().open({ kind: 'settings', section: 'skills' })}
          >
            {t('deployments.openSettings')}
          </button>
        </Empty>
      </div>
    );
  }

  return (
    <div className="deployments">
      <Header>
        {installed.length > 0 && (
          <Select
            value={sourceId ?? ''}
            onChange={(id) => useDeployments.setState({ sourceId: id, plan: null })}
            options={installed.map((s) => ({
              value: s.id,
              label: s.name + (s.currentLabel ? ` · ${s.currentLabel}` : ''),
            }))}
            aria-label={t('deployments.source')}
            title={t('deployments.source')}
          />
        )}
        <Segmented<'tree' | 'matrix'>
          value={layout}
          onChange={(l) => useDeployments.setState({ layout: l })}
          options={[
            {
              value: 'tree',
              label: (
                <>
                  <ListTree size={13} /> {t('deployments.layoutTree')}
                </>
              ),
            },
            {
              value: 'matrix',
              label: (
                <>
                  <Table2 size={13} /> {t('deployments.layoutMatrix')}
                </>
              ),
            },
          ]}
        />
      </Header>
      {!source ? (
        <div className="details-loading">
          <Spinner />
        </div>
      ) : !offers.length ? (
        <Empty icon={<PackageOpen size={36} />} title={t('deployments.noItems')} />
      ) : !groups.length ? (
        <Empty icon={<Folders size={36} />} title={t('deployments.noRepos')}>
          {t('deployments.noReposBody')}
        </Empty>
      ) : (
        <Body layout={layout} groups={groups} source={source} offers={offers} />
      )}
    </div>
  );
}

/** Largeur minimale de la colonne centrale (détail ou matrice). */
const CENTER_MIN = 380;
/** En dessous : plan sous l'arbre et le détail, sans poignées. */
const NARROW = PANELS.depTree.min + CENTER_MIN + PANELS.depPlan.min;

/**
 * Corps de la vue, sur toute la largeur : arbre, détail (ou matrice) et plan, séparés par
 * des poignées (largeurs mémorisées, double-clic pour revenir à la taille par défaut). La
 * colonne centrale garde au moins `CENTER_MIN` ; le plan cède la place en premier à
 * l'arbre. Trop étroit : le plan passe dessous.
 */
function Body({
  layout,
  groups,
  source,
  offers,
}: {
  layout: 'tree' | 'matrix';
  groups: Group[];
  source: SourceView;
  offers: Offer[];
}) {
  const [ref, width] = useWidthRef<HTMLDivElement>();
  const treePreferred = useLayout((s) => s.sizes.depTree);
  const planPreferred = useLayout((s) => s.sizes.depPlan);
  const tree = layout === 'tree';
  const narrow = width > 0 && width < NARROW;
  const measured = width > 0 && !narrow;
  // Le plan d'abord (l'arbre garde au moins sa largeur minimale), puis l'arbre.
  const planMax = width - CENTER_MIN - (tree ? PANELS.depTree.min : 0);
  const planWidth = measured ? Math.min(planPreferred, planMax) : planPreferred;
  const treeMax = width - CENTER_MIN - planWidth;
  const treeWidth = measured ? Math.min(treePreferred, treeMax) : treePreferred;
  // Astuce React : les largeurs passent par des variables CSS, le style reste dans le CSS.
  const style = { '--dep-tree': `${treeWidth}px`, '--dep-plan': `${planWidth}px` } as CSSProperties;

  return (
    <div ref={ref} className={`deployments-body ${layout}${narrow ? ' narrow' : ''}`} style={style}>
      {tree ? (
        <>
          <Tree groups={groups} sourceId={source.id} />
          {!narrow && <Splitter panel="depTree" edge="end" max={treeMax} current={treeWidth} />}
          <Detail groups={groups} sourceId={source.id} offers={offers} />
        </>
      ) : (
        <Matrix groups={groups} sourceId={source.id} offers={offers} />
      )}
      {!narrow && <Splitter panel="depPlan" edge="start" max={planMax} current={planWidth} />}
      <PlanPane groups={groups} label={source.currentLabel ?? ''} />
    </div>
  );
}

function Header({ children }: { children?: ReactNode }) {
  const t = useT();
  return (
    <div className="org-prs-head deployments-head">
      <button
        type="button"
        className="icon-btn"
        title={t('deployments.back')}
        onClick={() => useDeployments.setState({ open: false })}
      >
        <ArrowLeft size={17} />
      </button>
      <h2>{t('deployments.title')}</h2>
      <span className="grow" />
      {children}
    </div>
  );
}

/* ── Arbre des espaces et dépôts ──────────────────────────────────────────── */

/**
 * Lignes visibles : chaque espace, puis ses dossiers et dépôts (arborescence de l'espace,
 * dossiers repliés selon `collapsed`) ; les dépôts hors espace à plat. Avec un filtre (nom
 * ou chemin des dépôts), tout est déplié pour montrer les résultats.
 */
function useRows(groups: Group[], query: string, collapsed?: ReadonlySet<string>): Row[] {
  return useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows: Row[] = [];
    const walk = (root: string, nodes: WsNode[], depth: number) => {
      for (const node of nodes) {
        if (node.kind === 'repo') {
          rows.push({ type: 'repo', path: node.repo.path, root, depth });
          continue;
        }
        const closed = !q && !!collapsed?.has(dirKey(root, node));
        rows.push({ type: 'dir', root, dir: node, depth, collapsed: closed });
        if (!closed) walk(root, node.children, depth + 1);
      }
    };
    for (const group of groups) {
      if (group.root === null || !group.tree) {
        const repos = q ? group.repos.filter((p) => p.toLowerCase().includes(q)) : group.repos;
        if (q && !repos.length) continue;
        rows.push({ type: 'group', group });
        for (const path of repos) rows.push({ type: 'repo', path, root: null, depth: 0 });
        continue;
      }
      const tree = q
        ? buildWorkspaceTree(group.entries.filter((r) => r.path.toLowerCase().includes(q)))
        : group.tree;
      if (q && !tree.length) continue;
      rows.push({ type: 'group', group });
      walk(group.root, tree, 0);
    }
    return rows;
  }, [groups, query, collapsed]);
}

/** Clé stable d'une ligne (virtualisation). */
const rowKey = (r: Row) =>
  r.type === 'group'
    ? `g:${r.group.root ?? ''}`
    : r.type === 'dir'
      ? `d:${dirKey(r.root, r.dir)}`
      : `r:${r.path}`;

function Tree({ groups, sourceId }: { groups: Group[]; sourceId: string }) {
  const t = useT();
  const [query, setQuery] = useState('');
  const deferred = useDeferredValue(query);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const rows = useRows(groups, deferred, collapsed);
  // Fonction stable : les lignes de dossier (`memo`) ne se redessinent pas pour rien.
  const toggleDir = useCallback(
    (key: string) =>
      setCollapsed((c) => {
        const next = new Set(c);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      }),
    [],
  );
  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    getItemKey: (i) => rowKey(rows[i]),
    overscan: 12,
  });

  return (
    <div className="dep-tree">
      <label className="org-prs-search dep-search">
        <Search size={13} className="faint" />
        <input
          value={query}
          placeholder={t('deployments.filter')}
          aria-label={t('deployments.filter')}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
        />
      </label>
      <div className="dep-tree-scroll" ref={scrollRef}>
        <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
          {virtualizer.getVirtualItems().map((v) => {
            const row = rows[v.index];
            return (
              <div
                key={v.key}
                className="dep-row-wrap"
                style={{ transform: `translateY(${v.start}px)`, height: ROW_HEIGHT }}
              >
                {row.type === 'group' ? (
                  <GroupRow group={row.group} sourceId={sourceId} />
                ) : row.type === 'dir' ? (
                  <DirRow
                    root={row.root}
                    dir={row.dir}
                    depth={row.depth}
                    collapsed={row.collapsed}
                    sourceId={sourceId}
                    onToggle={toggleDir}
                  />
                ) : (
                  <RepoRow path={row.path} root={row.root} depth={row.depth} sourceId={sourceId} />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** Case à cocher à trois états (une partie des dépôts). */
function TriCheck({
  state,
  onChange,
  label,
}: {
  state: 'on' | 'off' | 'some';
  onChange: () => void;
  label: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = state === 'some';
  }, [state]);
  return (
    <input
      ref={ref}
      type="checkbox"
      checked={state === 'on'}
      aria-label={label}
      onChange={onChange}
    />
  );
}

const GroupRow = memo(function GroupRow({ group, sourceId }: { group: Group; sourceId: string }) {
  const t = useT();
  const root = group.root;
  // Astuce React : un sélecteur qui renvoie un objet stable (la règle enregistrée) ne
  // provoque un rendu que lorsque cette règle change.
  const stored = useDeployments((s) =>
    root ? s.rules.find((r) => r.sourceId === sourceId && r.root === root) : undefined,
  );
  const active = useDeployments((s) => !!root && s.selected === root);
  const rule = useMemo(
    () => (root ? (stored ?? emptyRule(sourceId, root)) : null),
    [stored, root, sourceId],
  );

  if (!rule || !root)
    return (
      <div className="dep-row dep-group outside">
        <FolderGit2 size={14} className="faint" />
        <span className="dep-name ellipsis">{group.name}</span>
      </div>
    );

  const included = group.repos.filter((p) => !exceptionOf(rule, p).excluded).length;
  const state: 'on' | 'off' | 'some' =
    !rule.items.length || included === 0 ? 'off' : included === group.repos.length ? 'on' : 'some';
  const toggle = () => {
    useDeployments.setState({ selected: root });
    if (!rule.items.length) return;
    let next = rule;
    for (const p of group.repos) next = setRepoExcluded(next, p, state === 'on');
    useDeployments.getState().saveRule(next);
  };

  return (
    <div className={`dep-row dep-group${active ? ' active' : ''}`}>
      <TriCheck
        state={state}
        onChange={toggle}
        label={t('deployments.includeAll', { name: group.name })}
      />
      <button
        type="button"
        className="dep-row-main"
        onClick={() => useDeployments.setState({ selected: root })}
        title={root}
      >
        <Folders size={14} className="faint" />
        <span className="dep-name ellipsis">{group.name}</span>
        {group.loading && <Spinner size={11} />}
        <span className="badge" title={t('deployments.itemsCount', { count: rule.items.length })}>
          {rule.items.length || '—'}
        </span>
      </button>
    </div>
  );
});

/**
 * Dossier de l'espace : déplier / replier, et inclure ou exclure d'un coup les dépôts
 * qu'il contient (exceptions à la règle de l'espace).
 */
const DirRow = memo(function DirRow({
  root,
  dir,
  depth,
  collapsed,
  sourceId,
  onToggle,
}: {
  root: string;
  dir: WsDir;
  depth: number;
  collapsed: boolean;
  sourceId: string;
  onToggle: (key: string) => void;
}) {
  const t = useT();
  const stored = useDeployments((s) =>
    s.rules.find((r) => r.sourceId === sourceId && r.root === root),
  );
  const rule = useMemo(() => stored ?? emptyRule(sourceId, root), [stored, sourceId, root]);
  const paths = dir.repos.map((r) => r.path);
  const included = paths.filter((p) => !exceptionOf(rule, p).excluded).length;
  const state: 'on' | 'off' | 'some' =
    !rule.items.length || included === 0 ? 'off' : included === paths.length ? 'on' : 'some';
  const include = () => {
    if (!rule.items.length) return;
    let next = rule;
    for (const p of paths) next = setRepoExcluded(next, p, state === 'on');
    useDeployments.getState().saveRule(next);
  };
  const key = dirKey(root, dir);
  return (
    <div className="dep-row dep-dir" style={{ paddingLeft: 28 + depth * INDENT }}>
      <TriCheck
        state={state}
        onChange={include}
        label={t('deployments.includeAll', { name: dir.name })}
      />
      <button
        type="button"
        className="dep-row-main"
        aria-expanded={!collapsed}
        title={`${root}/${dir.path}`}
        onClick={() => onToggle(key)}
      >
        {collapsed ? (
          <ChevronRight size={13} className="faint" />
        ) : (
          <ChevronDown size={13} className="faint" />
        )}
        {collapsed ? (
          <Folder size={14} className="dep-folder" />
        ) : (
          <FolderOpen size={14} className="dep-folder" />
        )}
        <span className="dep-name ellipsis">{dir.name}</span>
        <span className="faint dep-dir-count">{paths.length}</span>
      </button>
    </div>
  );
});

const RepoRow = memo(function RepoRow({
  path,
  root,
  depth,
  sourceId,
}: {
  path: string;
  /** Espace du dépôt ; `null` : hors espace, la règle porte le chemin du dépôt. */
  root: string | null;
  /** Niveau dans l'arborescence de l'espace. */
  depth: number;
  sourceId: string;
}) {
  const t = useT();
  const ruleRoot = root ?? path;
  const stored = useDeployments((s) =>
    s.rules.find((r) => r.sourceId === sourceId && r.root === ruleRoot),
  );
  const active = useDeployments((s) => s.selected === path);
  const pending = useDeployments((s) => {
    const p = s.plan?.find((x) => x.path === path);
    return p ? !isIdle(p) : false;
  });
  const rule = useMemo(() => stored ?? emptyRule(sourceId, ruleRoot), [stored, sourceId, ruleRoot]);
  const e = exceptionOf(rule, path);
  const count = effectiveItems(rule, path).length;
  const select = () => useDeployments.setState({ selected: path });

  const toggle = () => {
    select();
    if (root === null) return;
    if (e.excluded) useDeployments.getState().saveRule(setRepoExcluded(rule, path, false));
    else if (count) useDeployments.getState().saveRule(setRepoExcluded(rule, path, true));
  };

  return (
    <div
      className={`dep-row dep-repo${root === null ? ' solo' : ''}${active ? ' active' : ''}`}
      style={root === null ? undefined : { paddingLeft: 28 + depth * INDENT }}
    >
      {root !== null && (
        <TriCheck
          state={!e.excluded && count > 0 ? 'on' : 'off'}
          onChange={toggle}
          label={t('deployments.include')}
        />
      )}
      <button type="button" className="dep-row-main" onClick={select} title={path}>
        <span className={`dep-name mono ellipsis${e.excluded ? ' faint' : ''}`}>
          {repoName(path)}
        </span>
        {pending && <span className="dep-pending" title={t('deployments.pendingHint')} />}
        {e.excluded ? (
          <span className="badge">{t('deployments.excluded')}</span>
        ) : root !== null && isCustomized(rule, path) ? (
          <span className="badge accent">
            {[e.add.length ? `+${e.add.length}` : '', e.remove.length ? `−${e.remove.length}` : '']
              .filter(Boolean)
              .join(' ')}
          </span>
        ) : root === null && count ? (
          <span className="badge">{count}</span>
        ) : null}
      </button>
    </div>
  );
});

/* ── Détail de la sélection ───────────────────────────────────────────────── */

function Detail({
  groups,
  sourceId,
  offers,
}: {
  groups: Group[];
  sourceId: string;
  offers: Offer[];
}) {
  const t = useT();
  const selected = useDeployments((s) => s.selected);
  const rules = useDeployments((s) => s.rules);

  const group = groups.find((g) => g.root !== null && g.root === selected);
  const parent = group ? null : groups.find((g) => selected && g.repos.includes(selected));
  if (!selected || (!group && !parent))
    return (
      <div className="dep-detail dep-placeholder faint">
        <ListTree size={22} />
        {t('deployments.selectHint')}
      </div>
    );

  // Espace, ou dépôt hors espace : la règle porte sa racine. Dépôt d'un espace : exceptions.
  const ownRoot = group ? group.root! : parent!.root === null ? selected : null;
  if (ownRoot) {
    const rule = ruleFor(rules, sourceId, ownRoot);
    const save = useDeployments.getState().saveRule;
    return (
      <div className="dep-detail">
        <div className="dep-detail-head">
          {group ? <Folders size={15} /> : <FolderGit2 size={15} />}
          <strong className="ellipsis">{group ? group.name : repoName(selected)}</strong>
          <span className="mono faint ellipsis">{ownRoot}</span>
        </div>
        <p className="faint dep-scope">
          {group
            ? t('deployments.workspaceScope', { count: group.repos.length })
            : t('deployments.soloScope')}
        </p>
        <ItemList
          offers={offers}
          checked={(i) => rule.items.some((x) => itemId(x) === itemId(i))}
          onToggle={(i, on) => save(setWorkspaceItem(rule, i, on))}
        />
        <Options rule={rule} onChange={save} />
      </div>
    );
  }

  const root = parent!.root!;
  const rule = ruleFor(rules, sourceId, root);
  const e = exceptionOf(rule, selected);
  const effective = new Set(effectiveItems(rule, selected).map(itemId));
  const inherited = new Set(rule.items.map(itemId));
  const save = useDeployments.getState().saveRule;
  const tag = (i: RuleItem) => {
    if (e.excluded) return null;
    if (e.add.some((x) => itemId(x) === itemId(i)))
      return <span className="badge accent">{t('deployments.tags.added')}</span>;
    if (e.remove.some((x) => itemId(x) === itemId(i)))
      return <span className="badge accent">{t('deployments.tags.removed')}</span>;
    if (inherited.has(itemId(i)))
      return <span className="badge">{t('deployments.tags.inherited')}</span>;
    return null;
  };

  return (
    <div className="dep-detail">
      <div className="dep-detail-head">
        <FolderGit2 size={15} />
        <strong className="mono ellipsis">{repoName(selected)}</strong>
        <span className="badge">{t('deployments.inWorkspace', { name: parent!.name })}</span>
        <span className="grow" />
        {isCustomized(rule, selected) && !e.excluded && (
          <button
            type="button"
            className="btn small ghost"
            onClick={() => save(resetRepo(rule, selected))}
          >
            <RotateCcw size={13} /> {t('deployments.reset')}
          </button>
        )}
      </div>
      <p className="faint dep-scope">
        {e.excluded ? t('deployments.repoExcluded') : t('deployments.repoInherits')}
      </p>
      <label className="row-gap dep-include">
        <Switch
          on={!e.excluded}
          onChange={(on) => save(setRepoExcluded(rule, selected, !on))}
          label={t('deployments.include')}
        />
        <span>{t('deployments.include')}</span>
      </label>
      <ItemList
        offers={offers}
        disabled={e.excluded}
        checked={(i) => effective.has(itemId(i))}
        tag={tag}
        onToggle={(i, on) => save(setRepoItem(rule, selected, i, on))}
      />
      <p className="faint dep-scope">
        {t('deployments.optionsInherited', {
          targets: rule.skillTargets.map((x) => t(`sources.repo.targets.${x}`)).join(', ') || '—',
          instructions: t(`sources.repo.targets.${rule.instructionTarget}`),
          mode: t(`sources.repo.mode.${rule.mode}`),
        })}
      </p>
      <RepoPlanLines path={selected} />
    </div>
  );
}

function ItemList({
  offers,
  checked,
  onToggle,
  tag,
  disabled = false,
}: {
  offers: Offer[];
  checked: (i: RuleItem) => boolean;
  onToggle: (i: RuleItem, on: boolean) => void;
  tag?: (i: RuleItem) => ReactNode;
  disabled?: boolean;
}) {
  const t = useT();
  return (
    <>
      {KINDS.map((kind) => {
        const items = offers.filter((o) => o.kind === kind);
        if (!items.length) return null;
        return (
          <fieldset key={kind} className="repo-deploy-group dep-items">
            <legend>
              {KIND_ICONS[kind]} {t(`sources.repo.kinds.${kind}`)}
            </legend>
            {items.map((o) => (
              <label key={itemId(o)} className="repo-deploy-item">
                <input
                  type="checkbox"
                  checked={checked(o)}
                  disabled={disabled}
                  onChange={(e) => onToggle({ kind: o.kind, item: o.item }, e.target.checked)}
                />
                <span className="repo-deploy-text">
                  <span className="mono">{o.kind === 'hooks' ? o.title : o.item}</span>
                  {o.kind !== 'hooks' && o.description && (
                    <span className="faint ellipsis" title={o.description}>
                      {o.description}
                    </span>
                  )}
                </span>
                {tag?.(o)}
              </label>
            ))}
          </fieldset>
        );
      })}
    </>
  );
}

/** Destinations et mode de la règle d'un espace (ou d'un dépôt hors espace). */
function Options({ rule, onChange }: { rule: DeployRule; onChange: (rule: DeployRule) => void }) {
  const t = useT();
  const forced =
    isBlockTarget(rule.instructionTarget) || rule.instructionTarget === 'claude-local-md';
  return (
    <div className="dep-options">
      <div className="repo-deploy-targets">
        <span className="faint">{t('sources.repo.skillTargets')}</span>
        {(['claude', 'copilot'] as const).map((target) => (
          <label key={target} className="check">
            <input
              type="checkbox"
              checked={rule.skillTargets.includes(target)}
              onChange={(e) =>
                onChange({
                  ...rule,
                  skillTargets: e.target.checked
                    ? [...rule.skillTargets, target]
                    : rule.skillTargets.filter((x) => x !== target),
                })
              }
            />
            <span>{t(`sources.repo.targets.${target}`)}</span>
          </label>
        ))}
      </div>
      <label className="field repo-deploy-target">
        <span className="field-label">{t('sources.repo.instructionTarget')}</span>
        <Select<RepoTarget>
          value={rule.instructionTarget}
          onChange={(target) => onChange({ ...rule, instructionTarget: target })}
          options={INSTRUCTION_TARGETS.map((target) => ({
            value: target,
            label: t(`sources.repo.targets.${target}`),
          }))}
        />
        <span className="faint">{t(`sources.repo.targetHints.${rule.instructionTarget}`)}</span>
      </label>
      <div className="repo-deploy-mode">
        <span className="field-label">{t('sources.repo.facts.mode')}</span>
        <Segmented<RepoMode>
          value={rule.mode}
          onChange={(mode) => onChange({ ...rule, mode })}
          options={[
            {
              value: 'shared',
              label: (
                <>
                  <Users size={13} /> {t('sources.repo.mode.shared')}
                </>
              ),
            },
            {
              value: 'local',
              label: (
                <>
                  <HardDrive size={13} /> {t('sources.repo.mode.local')}
                </>
              ),
            },
          ]}
        />
        <p className="faint">{t(`sources.repo.modeHint.${rule.mode}`)}</p>
        {forced && (
          <p className="faint">
            {t('deployments.modeForced', {
              target: t(`sources.repo.targets.${rule.instructionTarget}`),
            })}
          </p>
        )}
      </div>
    </div>
  );
}

/* ── Matrice dépôts × éléments ────────────────────────────────────────────── */

function Matrix({
  groups,
  sourceId,
  offers,
}: {
  groups: Group[];
  sourceId: string;
  offers: Offer[];
}) {
  const t = useT();
  const rules = useDeployments((s) => s.rules);
  const save = useDeployments.getState().saveRule;
  const rows = useRows(groups, '');
  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  });
  const columns = `minmax(180px, 1.4fr) repeat(${offers.length}, minmax(64px, 1fr))`;

  const cell = useCallback(
    (row: Row, o: Offer) => {
      const item = { kind: o.kind, item: o.item };
      const id = itemId(item);
      if (row.type === 'dir') return null;
      if (row.type === 'group') {
        if (row.group.root === null) return null;
        const rule = ruleFor(rules, sourceId, row.group.root);
        const on = rule.items.some((x) => itemId(x) === id);
        const partial = Object.values(rule.repos).some(
          (e) => e.add.some((x) => itemId(x) === id) || e.remove.some((x) => itemId(x) === id),
        );
        return (
          <button
            type="button"
            className={`dep-cell${on ? ' on' : ''}`}
            title={t('deployments.matrix.workspaceCell')}
            onClick={() => save(setWorkspaceItem(rule, item, !on))}
          >
            {on ? (
              partial ? (
                <Minus size={13} />
              ) : (
                <Check size={13} />
              )
            ) : partial ? (
              <Minus size={13} />
            ) : null}
          </button>
        );
      }
      const root = row.root ?? row.path;
      const rule = ruleFor(rules, sourceId, root);
      if (row.root === null) {
        const on = rule.items.some((x) => itemId(x) === id);
        return (
          <button
            type="button"
            className={`dep-cell${on ? ' on' : ''}`}
            onClick={() => save(setWorkspaceItem(rule, item, !on))}
          >
            {on && <Check size={13} />}
          </button>
        );
      }
      const e = exceptionOf(rule, row.path);
      const added = e.add.some((x) => itemId(x) === id);
      const removed = e.remove.some((x) => itemId(x) === id);
      const inherited = rule.items.some((x) => itemId(x) === id);
      const on = !e.excluded && (added || (inherited && !removed));
      const cls = e.excluded
        ? ' excluded'
        : added
          ? ' on'
          : removed
            ? ' removed'
            : inherited
              ? ' inherited'
              : '';
      return (
        <button
          type="button"
          className={`dep-cell${cls}`}
          disabled={e.excluded}
          title={t(
            e.excluded
              ? 'deployments.matrix.excluded'
              : added
                ? 'deployments.matrix.added'
                : removed
                  ? 'deployments.matrix.removed'
                  : inherited
                    ? 'deployments.matrix.inherited'
                    : 'deployments.matrix.none',
          )}
          onClick={() => save(setRepoItem(rule, row.path, item, !on))}
        >
          {added ? (
            <Plus size={13} />
          ) : removed ? (
            <Minus size={13} />
          ) : inherited && !e.excluded ? (
            <Check size={13} />
          ) : null}
        </button>
      );
    },
    [rules, sourceId, save, t],
  );

  return (
    <div className="dep-matrix">
      <div className="dep-matrix-scroll" ref={scrollRef}>
        <div className="dep-matrix-head" style={{ gridTemplateColumns: columns }}>
          <span />
          {offers.map((o) => (
            <span key={itemId(o)} className="dep-matrix-col" title={o.description ?? o.title}>
              {KIND_ICONS[o.kind]}
              <span className="mono ellipsis">{o.kind === 'hooks' ? 'hooks' : o.item}</span>
            </span>
          ))}
        </div>
        <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
          {virtualizer.getVirtualItems().map((v) => {
            const row = rows[v.index];
            return (
              <div
                key={v.key}
                className={`dep-matrix-row${row.type === 'repo' ? '' : ` ${row.type}`}`}
                style={{
                  transform: `translateY(${v.start}px)`,
                  height: ROW_HEIGHT,
                  gridTemplateColumns: columns,
                }}
              >
                <span
                  className={`ellipsis${row.type === 'repo' ? ' mono dep-matrix-repo' : ''}`}
                  title={
                    row.type === 'repo'
                      ? row.path
                      : row.type === 'dir'
                        ? `${row.root}/${row.dir.path}`
                        : (row.group.root ?? '')
                  }
                  style={
                    row.type === 'group'
                      ? undefined
                      : { paddingLeft: 12 + (row.depth + 1) * INDENT }
                  }
                >
                  {row.type === 'group' ? (
                    <>
                      <Folders size={13} /> {row.group.name}
                    </>
                  ) : row.type === 'dir' ? (
                    <>
                      <FolderOpen size={13} className="dep-folder" /> {row.dir.name}
                    </>
                  ) : (
                    repoName(row.path)
                  )}
                </span>
                {offers.map((o) => (
                  <span key={itemId(o)} className="dep-matrix-cell">
                    {cell(row, o)}
                  </span>
                ))}
              </div>
            );
          })}
        </div>
      </div>
      <div className="dep-legend faint">
        <span>
          <span className="dep-cell on">
            <Check size={12} />
          </span>{' '}
          {t('deployments.matrix.chosen')}
        </span>
        <span>
          <span className="dep-cell inherited">
            <Check size={12} />
          </span>{' '}
          {t('deployments.matrix.inherited')}
        </span>
        <span>
          <span className="dep-cell on">
            <Plus size={12} />
          </span>{' '}
          {t('deployments.matrix.added')}
        </span>
        <span>
          <span className="dep-cell removed">
            <Minus size={12} />
          </span>{' '}
          {t('deployments.matrix.removed')}
        </span>
      </div>
    </div>
  );
}

/* ── Plan ─────────────────────────────────────────────────────────────────── */

/** Ce que le plan changera dans un dépôt (sous le détail du dépôt sélectionné). */
function RepoPlanLines({ path }: { path: string }) {
  const t = useT();
  const plan = useDeployments((s) => s.plan?.find((p) => p.path === path));
  if (!plan || isIdle(plan)) return null;
  return (
    <div className="dep-repo-plan">
      <div className="field-label">{t('deployments.plan.thisRepo')}</div>
      <PlanItems plan={plan} />
    </div>
  );
}

function PlanItems({ plan }: { plan: RepoPlan }) {
  const t = useT();
  if (plan.error) return <p className="dep-plan-error">{describeError(plan.error, t)}</p>;
  return (
    <ul className="dep-plan-items">
      {plan.add.map((a) => (
        <li key={`a${a.kind}${a.item}${a.target}`}>
          <CirclePlus size={13} className="ok" />
          <span className="mono ellipsis">{a.kind === 'hooks' ? 'hooks' : a.item}</span>
          <span className="faint ellipsis">
            {t(`sources.repo.targets.${a.target}`)} · {t(`sources.repo.mode.${a.mode}`)}
          </span>
        </li>
      ))}
      {plan.remove.map((r) => (
        <li key={`r${r.kind}${r.item}${r.target}`}>
          <CircleMinus size={13} className="error" />
          <span className="mono ellipsis">{r.kind === 'hooks' ? 'hooks' : r.item}</span>
          <span className="faint ellipsis">{t(`sources.repo.targets.${r.target}`)}</span>
        </li>
      ))}
      {plan.kept.map((k) => (
        <li key={`k${k.kind}${k.item}${k.target}`} title={t('deployments.plan.keptHint')}>
          <TriangleAlert size={13} className="warn" />
          <span className="mono ellipsis">{k.item}</span>
          <span className="faint ellipsis">{t('deployments.plan.kept')}</span>
        </li>
      ))}
    </ul>
  );
}

function PlanPane({ groups, label }: { groups: Group[]; label: string }) {
  const t = useT();
  const plan = useDeployments((s) => s.plan);
  const planning = useDeployments((s) => s.planning);
  const applying = useDeployments((s) => s.applying);
  const onBranch = useDeployments((s) => s.onBranch);
  const visible = useMemo(() => (plan ?? []).filter((p) => !isIdle(p)), [plan]);
  const totals = useMemo(() => planTotals(plan ?? []), [plan]);
  const names = useMemo(() => {
    const map = new Map<string, string>();
    for (const g of groups) {
      if (g.root === null) for (const p of g.repos) map.set(p, '');
      for (const r of g.entries) {
        const sub = r.relative.split('/').slice(0, -1).join('/');
        map.set(r.path, sub ? `${g.name}/${sub}` : g.name);
      }
    }
    return map;
  }, [groups]);

  return (
    <aside className="dep-plan">
      <div className="dep-plan-head">
        <strong>{t('deployments.plan.title')}</strong>
        {planning && <Spinner size={12} />}
      </div>
      {plan && !visible.length ? (
        <p className="faint dep-plan-empty">
          <Check size={14} /> {t('deployments.plan.empty')}
        </p>
      ) : (
        <>
          <div className="dep-plan-totals">
            <span>
              <CirclePlus size={13} className="ok" />{' '}
              {t('deployments.plan.add', { count: totals.add })}
            </span>
            <span>
              <CircleMinus size={13} className="error" />{' '}
              {t('deployments.plan.remove', { count: totals.remove })}
            </span>
            {totals.kept > 0 && (
              <span title={t('deployments.plan.keptHint')}>
                <TriangleAlert size={13} className="warn" />{' '}
                {t('deployments.plan.keptCount', { count: totals.kept })}
              </span>
            )}
            {totals.errors > 0 && (
              <span>
                <CircleAlert size={13} className="error" />{' '}
                {t('deployments.plan.errors', { count: totals.errors })}
              </span>
            )}
          </div>
          <div className="dep-plan-list">
            {visible.map((p) => (
              <button
                key={p.path}
                type="button"
                className="dep-plan-repo"
                title={p.path}
                onClick={() => useDeployments.setState({ selected: p.path, layout: 'tree' })}
              >
                <span className="mono ellipsis">{repoName(p.path)}</span>
                <span className="faint ellipsis">{names.get(p.path)}</span>
                <span className="dep-plan-counts">
                  {p.error ? (
                    <CircleAlert size={13} className="error" />
                  ) : (
                    <>
                      {p.add.length > 0 && <span className="ok">+{p.add.length}</span>}
                      {p.remove.length > 0 && <span className="error">−{p.remove.length}</span>}
                      {p.kept.length > 0 && <TriangleAlert size={12} className="warn" />}
                    </>
                  )}
                </span>
              </button>
            ))}
          </div>
        </>
      )}
      <div className="dep-plan-foot">
        <label className="row-gap">
          <Switch
            on={onBranch}
            onChange={(on) => useDeployments.setState({ onBranch: on })}
            label={t('deployments.plan.onBranch')}
          />
          <span>{t('deployments.plan.onBranch')}</span>
        </label>
        <p className="faint">
          {onBranch
            ? t('deployments.plan.onBranchHint', { name: updateBranchName(label) })
            : t('deployments.plan.commitHint')}
        </p>
        <button
          type="button"
          className="btn primary"
          disabled={applying || planning || totals.repos === 0}
          onClick={() => void useDeployments.getState().apply()}
        >
          {applying ? <Spinner size={12} /> : <PackageOpen size={14} />}
          {t('deployments.plan.apply', { count: totals.repos })}
        </button>
      </div>
    </aside>
  );
}
