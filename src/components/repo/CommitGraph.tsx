import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  Cloud,
  Copy,
  GitBranchPlus,
  GitCommitHorizontal,
  GitMerge,
  Monitor,
  RotateCcw,
  Search,
  Sparkles,
  Tag,
  Undo2,
  ListRestart,
  X,
} from 'lucide-react';
import { memo, startTransition, useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { t as translate, useLocale, useT } from '../../i18n';
import { git } from '../../lib/actions';
import { formatTime, shortId } from '../../lib/format';
import { createIncrementalLayout, type GraphRow } from '../../lib/graph';
import { supportsIssues } from '../../lib/issues';
import { commitRefs } from '../../lib/commitRefs';
import { hasTrackerMatch, type LinkRule } from '../../lib/links';
import type { CommitSummary, HostedRepo, RefInfo, RepoInfo } from '../../lib/types';
import { useAvatarUrl, useAvatars } from '../../store/avatars';
import { useRepos } from '../../store/repos';
import { ALL_BRANCHES, scopeIncludesHead, useGraphScope } from '../../store/graphScope';
import { ROW_HEIGHTS, useSettings } from '../../store/settings';
import { useUi } from '../../store/ui';
import { explainCommit } from '../../store/assist';
import { openMenu, type MenuItem } from '../Menu';
import { Empty } from '../ui';
import { GraphCell, graphWidth, type NodeKind } from './GraphCell';
import { GraphScopeButton } from './GraphScopeButton';
import { MentionChips } from './IssueMentions';
import { openIssueHref } from '../../lib/openMention';
import { LinkedText, useLinkRules } from '../LinkedText';
import { refMenu } from './refMenu';
import { compareItems } from './compareMenu';
import { inFirstParentChain } from '../../lib/interactiveRebase';
import { explorerItem } from './explorerMenu';
import { formatShortcut } from '../../lib/shortcuts';
import { useVisibleRefs } from '../../store/repoSettings';

/** Identifiant de la ligne « modifications en cours » en tête du graphe. */
const WIP = '__wip__';
/** Largeur minimale de la colonne du graphe (titre de l'en-tête lisible). */
const MIN_GRAPH_WIDTH = 76;
/** Nombre de voies au-delà duquel le graphe défile horizontalement dans sa colonne. */
const MAX_LANES = 14;

interface Row {
  commit: CommitSummary | null;
  graph: GraphRow;
}

/** Étiquette d'une branche : locale et distante réunies si elles pointent le même commit. */
interface Label {
  name: string;
  local: RefInfo | null;
  remotes: RefInfo[];
  tag: RefInfo | null;
  head: boolean;
}

function labelsByCommit(refs: RefInfo[]) {
  const map = new Map<string, Label[]>();
  const add = (target: string, label: Label) => {
    const list = map.get(target) ?? [];
    list.push(label);
    map.set(target, list);
  };
  const remotes = refs.filter((r) => r.kind === 'remote' && !r.shorthand.endsWith('/HEAD'));
  const used = new Set<string>();
  for (const ref of refs) {
    if (ref.kind === 'local') {
      const twins = remotes.filter(
        (r) =>
          r.target === ref.target && r.shorthand.split('/').slice(1).join('/') === ref.shorthand,
      );
      twins.forEach((t) => used.add(t.name));
      add(ref.target, {
        name: ref.shorthand,
        local: ref,
        remotes: twins,
        tag: null,
        head: ref.isHead,
      });
    } else if (ref.kind === 'tag') {
      add(ref.target, { name: ref.shorthand, local: null, remotes: [], tag: ref, head: false });
    }
  }
  for (const ref of remotes) {
    if (!used.has(ref.name))
      add(ref.target, { name: ref.shorthand, local: null, remotes: [ref], tag: null, head: false });
  }
  // Branche courante d'abord, puis branches, puis tags.
  for (const list of map.values())
    list.sort((a, b) => Number(b.head) - Number(a.head) || Number(!!a.tag) - Number(!!b.tag));
  return map;
}

/**
 * Graphe des commits, virtualisé (des dizaines de milliers de lignes restent fluides).
 * Astuce React : `memo` (la vue du dépôt qui le contient se redessine sans lui) et un
 * sélecteur limité aux champs lus ici : le détail du commit sélectionné, chargé après
 * chaque flèche, ne redessine pas le graphe.
 */
export const CommitGraph = memo(function CommitGraph({ path }: { path: string }) {
  const t = useT();
  const repo = useRepos(
    useShallow((s) => {
      const r = s.repos[path];
      if (!r) return null;
      return {
        info: r.info,
        commits: r.commits,
        stashes: r.stashes,
        refs: r.refs,
        hasMore: r.hasMore,
        selection: r.selection,
      };
    }),
  );
  const density = useSettings((s) => s.density);
  const relative = useSettings((s) => s.relativeDates);
  const rowHeight = ROW_HEIGHTS[density];
  const scrollRef = useRef<HTMLDivElement>(null);
  // Recherche transmise par `GraphSearch` (en transition : voir plus bas).
  const [query, setQuery] = useState('');

  const info = repo?.info;
  const commits = repo?.commits;
  const stashes = repo?.stashes;
  // Modifications en cours : seulement si la branche courante est dans la portée du graphe.
  const scope = useGraphScope((s) => s.scopes[path] ?? ALL_BRANCHES);
  const wip = !!info && info.changes > 0 && scopeIncludesHead(scope, info);
  const headCommit = info?.head.commit ?? null;

  // Disposition du graphe, recalculée seulement quand l'historique change (astuce React :
  // `useMemo` garde le résultat d'un calcul coûteux entre deux rendus). Défilement infini :
  // une page ajoutée au bout poursuit la disposition au lieu de tout recalculer.
  const layout = useMemo(() => createIncrementalLayout(), []);
  const { rows, lanes } = useMemo(() => {
    const list = commits ?? [];
    const stashIds = new Set((stashes ?? []).map((s) => s.id));
    const input = list.map((c) => ({
      id: c.id,
      parents: stashIds.has(c.id) ? c.parents.slice(0, 1) : c.parents,
    }));
    if (wip) input.unshift({ id: WIP, parents: headCommit ? [headCommit] : [] });
    const context = `${wip ? headCommit : '-'} ${[...stashIds].join(',')}`;
    const graph = layout(list, context, input, wip ? 1 : 0);
    const rows: Row[] = graph.rows.map((g, i) => ({
      commit: wip ? (i === 0 ? null : list[i - 1]) : list[i],
      graph: g,
    }));
    return { rows, lanes: graph.width };
  }, [commits, stashes, wip, headCommit, layout]);

  // Étiquettes des branches visibles (sans les branches masquées des paramètres du dépôt).
  const visibleRefs = useVisibleRefs(path, repo?.refs);
  const labels = useMemo(() => labelsByCommit(visibleRefs), [visibleRefs]);
  // Colonne « Issues » : hébergeur qui gère les issues, et au moins une mention chargée.
  const graphIssues = useSettings((s) => s.graphIssues);
  const remotes = info?.remotes;
  const hosted = useMemo(
    () => remotes?.find((r) => r.name === 'origin')?.hosted ?? remotes?.[0]?.hosted ?? null,
    [remotes],
  );
  const issuesHost = supportsIssues(hosted?.provider);
  const hasMentions = useMemo(() => !!commits?.some((c) => c.issues?.length), [commits]);
  // Règles de liens (une seule fois pour tout le graphe : les lignes reçoivent le même
  // tableau, ce qui garde leur `memo` efficace), et références des règles personnalisées
  // (Jira…) : elles montrent la colonne même chez un hébergeur sans issues.
  const linkRules = useLinkRules(path);
  const hasRuleRefs = useMemo(
    () =>
      linkRules.some((r) => r.custom) &&
      !!commits?.some((c) => hasTrackerMatch(c.summary, linkRules)),
    [commits, linkRules],
  );
  const showIssues = graphIssues && ((issuesHost && hasMentions) || hasRuleRefs);
  const stashIds = useMemo(() => new Set((stashes ?? []).map((s) => s.id)), [stashes]);
  // Largeur minimale : le titre « Graphe » de l'en-tête doit tenir avec une seule voie.
  const width = Math.max(graphWidth(Math.min(lanes, MAX_LANES)), MIN_GRAPH_WIDTH);

  // Recherche : texte de chaque commit mis en minuscules une seule fois (pas à chaque
  // frappe). La saisie vit dans `GraphSearch` ; le graphe ne reçoit la recherche qu'en
  // transition, pour rester fluide sur 50 000 commits.
  const haystacks = useMemo(
    () =>
      (commits ?? []).map(
        (c) => [c.id, `${c.summary}\0${c.author.name}\0${c.author.email}`.toLowerCase()] as const,
      ),
    [commits],
  );
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    const set = new Set<string>();
    for (const [id, text] of haystacks) {
      if (id.startsWith(q) || text.includes(q)) set.add(id);
    }
    return set;
  }, [haystacks, query]);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowHeight,
    overscan: 16,
  });
  useEffect(() => {
    virtualizer.measure();
  }, [rowHeight, virtualizer]);

  const items = virtualizer.getVirtualItems();
  const last = items.at(-1)?.index ?? 0;
  useEffect(() => {
    if (repo?.hasMore && last > rows.length - 300) void useRepos.getState().loadMore(path);
  }, [last, rows.length, repo?.hasMore, path]);

  // Avatars des auteurs visibles, demandés par lots à l'hébergeur (voir store/avatars).
  const first = items[0]?.index ?? 0;
  const gravatar = useSettings((s) => s.gravatar);
  useEffect(() => {
    const seen = new Map<string, string>();
    for (let i = Math.max(0, first - 20); i <= Math.min(rows.length - 1, last + 20); i++) {
      const commit = rows[i]?.commit;
      if (commit && !seen.has(commit.author.email)) seen.set(commit.author.email, commit.id);
    }
    useAvatars.getState().request(
      path,
      [...seen].map(([email, sha]) => ({ email, sha })),
    );
  }, [path, first, last, rows, gravatar]);

  // La sélection change ailleurs (branche cliquée à gauche) : on l'amène dans la vue.
  const selection = repo?.selection;
  // Recherche linéaire mémorisée : le graphe se re-rend à chaque pas de défilement.
  const selectedIndex = useMemo(
    () =>
      rows.findIndex((r) =>
        selection?.kind === 'wip'
          ? r.commit === null
          : selection?.kind === 'commit' && r.commit?.id === selection.id,
      ),
    [rows, selection],
  );
  useEffect(() => {
    if (selectedIndex >= 0) virtualizer.scrollToIndex(selectedIndex, { align: 'auto' });
  }, [selectedIndex, virtualizer]);

  if (!repo || !info) return null;

  const select = (row: Row) =>
    useRepos
      .getState()
      .select(path, row.commit ? { kind: 'commit', id: row.commit.id } : { kind: 'wip' });

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const next = Math.max(
      0,
      Math.min(rows.length - 1, selectedIndex + (e.key === 'ArrowDown' ? 1 : -1)),
    );
    if (rows[next]) select(rows[next]);
  };

  const jumpToMatch = (step: 1 | -1) => {
    if (!matches?.size) return;
    const n = rows.length;
    for (let k = 1; k <= n; k++) {
      const i = (selectedIndex + step * k + n) % n;
      const id = rows[i].commit?.id;
      if (id && matches.has(id)) {
        select(rows[i]);
        return;
      }
    }
  };

  if (!rows.length) {
    return (
      <Empty icon={<GitCommitHorizontal size={40} />} title={t('repo.graph.emptyTitle')}>
        {t('repo.graph.emptyBody')}
      </Empty>
    );
  }

  return (
    <div
      className={`graph${showIssues ? ' with-issues' : ''}`}
      style={{ '--graph-width': `${width}px`, '--row-h': `${rowHeight}px` } as React.CSSProperties}
    >
      <div
        className="graph-header"
        onContextMenu={(e) => {
          if (!issuesHost) return;
          openMenu(e, [
            {
              label: t('issues.mentions.showColumn'),
              icon: graphIssues ? <Check size={15} /> : undefined,
              onClick: () => useSettings.getState().set({ graphIssues: !graphIssues }),
            },
          ]);
        }}
      >
        <div className="col-graph">{t('repo.graph.colGraph')}</div>
        <div className="col-message">
          {t('repo.graph.colMessage')}
          <GraphScopeButton path={path} />
          <GraphSearch
            count={matches ? matches.size : null}
            onQuery={setQuery}
            onJump={jumpToMatch}
          />
        </div>
        {showIssues && <div className="col-issues">{t('repo.graph.colIssues')}</div>}
        <div className="col-author">{t('repo.graph.colAuthor')}</div>
        <div className="col-date">{t('repo.graph.colDate')}</div>
        <div className="col-sha">{t('repo.graph.colSha')}</div>
      </div>
      <div className="graph-scroll" ref={scrollRef} tabIndex={0} onKeyDown={onKey}>
        <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
          {items.map((item) => {
            const row = rows[item.index];
            const commit = row.commit;
            const id = commit?.id;
            return (
              <CommitRow
                key={id ?? WIP}
                top={item.start}
                row={row}
                info={info}
                height={rowHeight}
                width={width}
                labels={id ? labels.get(id) : undefined}
                stash={!!id && stashIds.has(id)}
                selected={selectedIndex === item.index}
                dimmed={!!matches && (!id || !matches.has(id))}
                relative={relative}
                path={path}
                issues={showIssues}
                hosted={hosted}
                rules={linkRules}
              />
            );
          })}
        </div>
        {repo.hasMore && <div className="graph-more">{t('repo.graph.loadingMore')}</div>}
      </div>
    </div>
  );
});

/**
 * Champ de recherche de l'historique (message, auteur, SHA), avec le nombre de commits
 * trouvés et le passage au précédent / suivant.
 *
 * Astuce React : le texte tapé est un état local de ce petit composant ; une frappe ne
 * redessine donc que lui. Le graphe reçoit la recherche par `startTransition` : un rendu
 * « non urgent », que React interrompt si une autre touche arrive. Avant, l'état vivait
 * dans `CommitGraph` : chaque lettre redessinait l'en-tête et comparait toutes les lignes
 * visibles avant d'afficher le caractère (`useDeferredValue` ne retarde que le filtrage).
 */
function GraphSearch({
  count,
  onQuery,
  onJump,
}: {
  /** Commits trouvés (`null` : pas de recherche). */
  count: number | null;
  onQuery: (query: string) => void;
  onJump: (step: 1 | -1) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  const change = (value: string) => {
    setText(value);
    startTransition(() => onQuery(value));
  };
  return (
    <div className={`graph-search${focused || text ? ' open' : ''}`}>
      <Search size={13} />
      <input
        placeholder={t('repo.graph.search')}
        value={text}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(e) => change(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onJump(e.shiftKey ? -1 : 1);
          if (e.key === 'Escape') change('');
        }}
      />
      {count !== null && text && (
        <>
          <span className="graph-search-count">{count.toLocaleString(locale)}</span>
          <button
            type="button"
            className="icon-btn small"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onJump(-1)}
            title={t('repo.graph.previous', {
              shortcut: formatShortcut({ shift: true, key: 'Enter' }, t),
            })}
          >
            <ArrowUp size={13} />
          </button>
          <button
            type="button"
            className="icon-btn small"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onJump(1)}
            title={t('repo.graph.next', { shortcut: formatShortcut({ key: 'Enter' }, t) })}
          >
            <ArrowDown size={13} />
          </button>
          <button
            type="button"
            className="icon-btn small"
            onClick={() => change('')}
            title={t('repo.graph.clear')}
          >
            <X size={13} />
          </button>
        </>
      )}
    </div>
  );
}

const CommitRow = memo(function CommitRow({
  top,
  row,
  info,
  height,
  width,
  labels,
  stash,
  selected,
  dimmed,
  relative,
  path,
  issues,
  hosted,
  rules,
}: {
  top: number;
  row: Row;
  info: RepoInfo;
  height: number;
  width: number;
  labels?: Label[];
  stash: boolean;
  selected: boolean;
  dimmed: boolean;
  relative: boolean;
  path: string;
  /** Colonne « Issues » affichée. */
  issues: boolean;
  hosted: HostedRepo | null;
  /** Règles de liens du dépôt (références cliquables, colonne « Issues »). */
  rules: LinkRule[];
}) {
  // Astuce React : un hook dans un composant `memo` l'abonne quand même à la langue.
  const t = useT();
  const avatar = useAvatarUrl(row.commit?.author.email, 48);
  const markFailed = useAvatars((s) => s.markFailed);
  const commit = row.commit;
  // Pastilles de la ligne, calculées une fois par commit (et non à chaque défilement) :
  // mentions du moteur si l'hébergeur gère les issues, plus les règles personnalisées.
  const refs = useMemo(
    () =>
      issues && commit
        ? commitRefs(
            commit.summary,
            supportsIssues(hosted?.provider) ? commit.issues : [],
            rules,
            hosted,
          )
        : null,
    [issues, commit, rules, hosted],
  );
  // Pas de fonction passée en propriété : une nouvelle fonction à chaque rendu du graphe
  // annulerait `memo` (toutes les lignes visibles se re-rendraient à chaque défilement).
  const onSelect = () =>
    useRepos.getState().select(path, commit ? { kind: 'commit', id: commit.id } : { kind: 'wip' });
  const kind: NodeKind = !commit
    ? 'wip'
    : stash
      ? 'stash'
      : commit.parents.length > 1
        ? 'merge'
        : 'commit';
  const color = `var(--lane-${row.graph.color})`;
  const style = {
    transform: `translateY(${top}px)`,
    height,
    '--lane': color,
  } as React.CSSProperties;
  const className = `graph-row${selected ? ' selected' : ''}${dimmed ? ' dimmed' : ''}${kind === 'merge' ? ' merge' : ''}`;

  if (!commit) {
    return (
      <div className={`${className} wip`} style={style} onClick={onSelect}>
        <div className="col-graph">
          <GraphCell
            row={row.graph}
            width={width}
            height={height}
            kind="wip"
            author=""
            head={false}
          />
        </div>
        <div className="col-message">
          <span className="wip-label">{t('repo.graph.wip')}</span>
          <span className="badge accent">{info.changes}</span>
          {info.conflicts > 0 && (
            <span className="badge error">
              {t('repo.graph.conflicted', { count: info.conflicts })}
            </span>
          )}
        </div>
        {issues && <div className="col-issues" />}
        <div className="col-author" />
        <div className="col-date" />
        <div className="col-sha" />
      </div>
    );
  }

  return (
    <div
      className={className}
      style={style}
      onClick={onSelect}
      onDoubleClick={() => {
        const local = labels?.find((l) => l.local && !l.head)?.local;
        if (local) void git.checkoutRef(path, local);
      }}
      onContextMenu={(e) => {
        onSelect();
        openMenu(e, commitMenu(path, commit, info));
      }}
    >
      <div className="col-graph">
        <GraphCell
          row={row.graph}
          width={width}
          height={height}
          kind={kind}
          author={commit.author.name}
          avatar={avatar}
          onAvatarError={markFailed}
          head={commit.id === info.head.commit}
        />
      </div>
      <div className="col-message">
        {labels?.map((label) => (
          <RefLabel key={label.name} label={label} path={path} />
        ))}
        <span className="commit-summary" title={commit.summary}>
          {stash && <span className="faint">{t('repo.graph.stashPrefix')} </span>}
          <LinkedText
            text={commit.summary}
            rules={rules}
            onOpen={(href) => openIssueHref(path, href, hosted)}
          />
        </span>
      </div>
      {issues && (
        <div className="col-issues">
          {refs && (refs.mentions.length > 0 || refs.links.length > 0) && (
            <MentionChips path={path} mentions={refs.mentions} links={refs.links} hosted={hosted} />
          )}
        </div>
      )}
      <div className="col-author" title={commit.author.email}>
        {commit.author.name}
      </div>
      <div className="col-date" title={new Date(commit.author.time * 1000).toLocaleString('fr')}>
        {formatTime(commit.author.time, relative)}
      </div>
      <div className="col-sha mono">{shortId(commit.id)}</div>
    </div>
  );
});

function RefLabel({ label, path }: { label: Label; path: string }) {
  const ref = label.local ?? label.tag ?? label.remotes[0];
  const multipleRemotes = label.remotes.length > 1;
  return (
    <span
      className={`ref-label${label.head ? ' head' : ''}${label.tag ? ' tag' : ''}${!label.local && !label.tag ? ' remote' : ''}`}
      title={[label.name, ...label.remotes.map((r) => r.shorthand)].join(' · ')}
      onContextMenu={(e) => {
        e.stopPropagation();
        if (ref) openMenu(e, refMenu(path, ref));
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        if (ref) void git.checkoutRef(path, ref);
      }}
    >
      {label.head && <Check size={11} strokeWidth={3} />}
      {label.tag ? <Tag size={11} /> : label.local ? <Monitor size={11} /> : null}
      {label.remotes.length > 0 && <Cloud size={11} />}
      <span className="ref-name">{label.name}</span>
      {multipleRemotes && <ChevronDown size={10} />}
    </span>
  );
}

function commitMenu(path: string, commit: CommitSummary, info: RepoInfo): MenuItem[] {
  const t = translate;
  const open = useUi.getState().open;
  const branch = info.head.branch;
  const isHead = commit.id === info.head.commit;
  return [
    `#${shortId(commit.id)} · ${commit.summary.slice(0, 40)}`,
    !isHead && {
      label: t('repo.commitMenu.checkout'),
      icon: <Check size={15} />,
      onClick: () => void git.checkoutCommit(path, commit.id),
    },
    {
      label: t('repo.commitMenu.newBranchHere'),
      icon: <GitBranchPlus size={15} />,
      onClick: () => open({ kind: 'branch', path, from: commit.id, fromLabel: shortId(commit.id) }),
    },
    {
      label: t('repo.commitMenu.newTagHere'),
      icon: <Tag size={15} />,
      onClick: () => open({ kind: 'tag', path, target: commit.id }),
    },
    // Comparer avec la branche courante (commit abrégé : plus lisible dans la vue).
    ...compareItems(path, isHead ? (branch ?? 'HEAD') : shortId(commit.id)),
    explorerItem(path, commit.id),
    '-',
    !isHead && {
      label: t('repo.commitMenu.cherryPickInto', { branch: branch ?? 'HEAD' }),
      icon: <GitCommitHorizontal size={15} />,
      onClick: () => void git.cherryPick(path, commit.id),
    },
    !isHead && {
      label: t('repo.commitMenu.mergeInto', { branch: branch ?? 'HEAD' }),
      icon: <GitMerge size={15} />,
      onClick: () => void git.merge(path, commit.id),
    },
    !isHead &&
      branch && {
        label: t('repo.commitMenu.rebaseHere', { branch }),
        onClick: () => void git.rebase(path, commit.id),
      },
    info.state === 'clean' &&
      inFirstParentChain(
        useRepos.getState().repos[path]?.commits ?? [],
        info.head.commit,
        commit.id,
      ) && {
        label: t('rebase.menu'),
        icon: <ListRestart size={15} />,
        onClick: () => open({ kind: 'interactive-rebase', path, from: commit.id }),
      },
    {
      label: t('repo.commitMenu.revert'),
      icon: <Undo2 size={15} />,
      onClick: () => void git.revert(path, commit.id),
    },
    branch && !isHead && `#${t('repo.commitMenu.resetHere', { branch })}`,
    branch &&
      !isHead && {
        label: t('repo.commitMenu.resetSoft'),
        icon: <RotateCcw size={15} />,
        onClick: () => git.reset(path, commit.id, 'soft'),
      },
    branch &&
      !isHead && {
        label: t('repo.commitMenu.resetMixed'),
        onClick: () => git.reset(path, commit.id, 'mixed'),
      },
    branch &&
      !isHead && {
        label: t('repo.commitMenu.resetHard'),
        danger: true,
        onClick: () => git.reset(path, commit.id, 'hard'),
      },
    useSettings.getState().aiEnabled && '-',
    useSettings.getState().aiEnabled && {
      label: t('assist.explain.action'),
      icon: <Sparkles size={15} />,
      onClick: () => {
        useRepos.getState().select(path, { kind: 'commit', id: commit.id });
        void explainCommit(path, commit.id);
      },
    },
    '-',
    {
      label: t('repo.commitMenu.copySha'),
      icon: <Copy size={15} />,
      onClick: () => void navigator.clipboard.writeText(commit.id),
    },
    {
      label: t('repo.commitMenu.copyMessage'),
      onClick: () => void navigator.clipboard.writeText(commit.summary),
    },
  ] as MenuItem[];
}
