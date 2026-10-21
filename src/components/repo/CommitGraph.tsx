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
  Tag,
  Undo2,
  X,
} from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { git } from '../../lib/actions';
import { formatTime, shortId } from '../../lib/format';
import { layoutGraph, type GraphRow } from '../../lib/graph';
import type { CommitSummary, RefInfo, RepoInfo } from '../../lib/types';
import { useRepo, useRepos } from '../../store/repos';
import { ROW_HEIGHTS, useSettings } from '../../store/settings';
import { useUi } from '../../store/ui';
import { openMenu, type MenuItem } from '../Menu';
import { Empty } from '../ui';
import { GraphCell, graphWidth, type NodeKind } from './GraphCell';
import { refMenu } from './refMenu';

/** Identifiant de la ligne « modifications en cours » en tête du graphe. */
const WIP = '__wip__';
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

/** Graphe des commits, virtualisé (des dizaines de milliers de lignes restent fluides). */
export function CommitGraph({ path }: { path: string }) {
  const repo = useRepo(path);
  const density = useSettings((s) => s.density);
  const relative = useSettings((s) => s.relativeDates);
  const rowHeight = ROW_HEIGHTS[density];
  const scrollRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);

  const info = repo?.info;
  const commits = repo?.commits;
  const stashes = repo?.stashes;
  const wip = !!info && info.changes > 0;
  const headCommit = info?.head.commit ?? null;

  // Disposition du graphe, recalculée seulement quand l'historique change (astuce React :
  // `useMemo` garde le résultat d'un calcul coûteux entre deux rendus).
  const { rows, lanes } = useMemo(() => {
    const list = commits ?? [];
    const stashIds = new Set((stashes ?? []).map((s) => s.id));
    const input = list.map((c) => ({
      id: c.id,
      parents: stashIds.has(c.id) ? c.parents.slice(0, 1) : c.parents,
    }));
    if (wip) input.unshift({ id: WIP, parents: headCommit ? [headCommit] : [] });
    const graph = layoutGraph(input);
    const rows: Row[] = graph.rows.map((g, i) => ({
      commit: wip ? (i === 0 ? null : list[i - 1]) : list[i],
      graph: g,
    }));
    return { rows, lanes: graph.width };
  }, [commits, stashes, wip, headCommit]);

  const labels = useMemo(() => labelsByCommit(repo?.refs ?? []), [repo?.refs]);
  const stashIds = useMemo(() => new Set((stashes ?? []).map((s) => s.id)), [stashes]);
  const width = graphWidth(Math.min(lanes, MAX_LANES));

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    const set = new Set<string>();
    for (const c of commits ?? []) {
      if (
        c.summary.toLowerCase().includes(q) ||
        c.id.startsWith(q) ||
        c.author.name.toLowerCase().includes(q) ||
        c.author.email.toLowerCase().includes(q)
      )
        set.add(c.id);
    }
    return set;
  }, [commits, query]);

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

  // La sélection change ailleurs (branche cliquée à gauche) : on l'amène dans la vue.
  const selection = repo?.selection;
  const selectedIndex = rows.findIndex((r) =>
    selection?.kind === 'wip'
      ? r.commit === null
      : selection?.kind === 'commit' && r.commit?.id === selection.id,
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
      <Empty icon={<GitCommitHorizontal size={40} />} title="Aucun commit">
        Ce dépôt est vide. Ajoutez des fichiers puis créez le premier commit dans le panneau de
        droite.
      </Empty>
    );
  }

  return (
    <div
      className="graph"
      style={{ '--graph-width': `${width}px`, '--row-h': `${rowHeight}px` } as React.CSSProperties}
    >
      <div className="graph-header">
        <div className="col-graph">Graphe</div>
        <div className="col-message">
          Message
          <div className={`graph-search${searchOpen || query ? ' open' : ''}`}>
            <Search size={13} />
            <input
              placeholder="Rechercher (message, auteur, SHA)"
              value={query}
              onFocus={() => setSearchOpen(true)}
              onBlur={() => setSearchOpen(false)}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') jumpToMatch(e.shiftKey ? -1 : 1);
                if (e.key === 'Escape') setQuery('');
              }}
            />
            {matches && (
              <>
                <span className="graph-search-count">{matches.size}</span>
                <button
                  type="button"
                  className="icon-btn small"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => jumpToMatch(-1)}
                  title="Précédent (Maj+Entrée)"
                >
                  <ArrowUp size={13} />
                </button>
                <button
                  type="button"
                  className="icon-btn small"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => jumpToMatch(1)}
                  title="Suivant (Entrée)"
                >
                  <ArrowDown size={13} />
                </button>
                <button
                  type="button"
                  className="icon-btn small"
                  onClick={() => setQuery('')}
                  title="Effacer"
                >
                  <X size={13} />
                </button>
              </>
            )}
          </div>
        </div>
        <div className="col-author">Auteur</div>
        <div className="col-date">Date</div>
        <div className="col-sha">SHA</div>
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
                onSelect={() => select(row)}
              />
            );
          })}
        </div>
        {repo.hasMore && <div className="graph-more">Chargement de l’historique…</div>}
      </div>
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
  onSelect,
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
  onSelect: () => void;
}) {
  const commit = row.commit;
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
          <span className="wip-label">// Modifications en cours</span>
          <span className="badge accent">{info.changes}</span>
          {info.conflicts > 0 && <span className="badge error">{info.conflicts} en conflit</span>}
        </div>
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
          head={commit.id === info.head.commit}
        />
      </div>
      <div className="col-message">
        {labels?.map((label) => (
          <RefLabel key={label.name} label={label} path={path} />
        ))}
        <span className="commit-summary" title={commit.summary}>
          {stash && <span className="faint">Remise : </span>}
          {commit.summary}
        </span>
      </div>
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
  const open = useUi.getState().open;
  const branch = info.head.branch;
  const isHead = commit.id === info.head.commit;
  return [
    `#${shortId(commit.id)} · ${commit.summary.slice(0, 40)}`,
    !isHead && {
      label: 'Extraire ce commit (HEAD détachée)',
      icon: <Check size={15} />,
      onClick: () => void git.checkoutCommit(path, commit.id),
    },
    {
      label: 'Nouvelle branche ici…',
      icon: <GitBranchPlus size={15} />,
      onClick: () => open({ kind: 'branch', path, from: commit.id, fromLabel: shortId(commit.id) }),
    },
    {
      label: 'Nouveau tag ici…',
      icon: <Tag size={15} />,
      onClick: () => open({ kind: 'tag', path, target: commit.id }),
    },
    '-',
    !isHead && {
      label: `Cherry-pick dans ${branch ?? 'HEAD'}`,
      icon: <GitCommitHorizontal size={15} />,
      onClick: () => void git.cherryPick(path, commit.id),
    },
    !isHead && {
      label: `Fusionner dans ${branch ?? 'HEAD'}`,
      icon: <GitMerge size={15} />,
      onClick: () => void git.merge(path, commit.id),
    },
    !isHead &&
      branch && { label: `Rebaser ${branch} ici`, onClick: () => void git.rebase(path, commit.id) },
    {
      label: 'Annuler ce commit (revert)',
      icon: <Undo2 size={15} />,
      onClick: () => void git.revert(path, commit.id),
    },
    branch && !isHead && '#Réinitialiser ' + branch + ' ici',
    branch &&
      !isHead && {
        label: 'Soft (garder l’index)',
        icon: <RotateCcw size={15} />,
        onClick: () => git.reset(path, commit.id, 'soft'),
      },
    branch &&
      !isHead && {
        label: 'Mixed (garder les fichiers)',
        onClick: () => git.reset(path, commit.id, 'mixed'),
      },
    branch &&
      !isHead && {
        label: 'Hard (tout abandonner)',
        danger: true,
        onClick: () => git.reset(path, commit.id, 'hard'),
      },
    '-',
    {
      label: 'Copier le SHA',
      icon: <Copy size={15} />,
      onClick: () => void navigator.clipboard.writeText(commit.id),
    },
    {
      label: 'Copier le message',
      onClick: () => void navigator.clipboard.writeText(commit.summary),
    },
  ] as MenuItem[];
}
