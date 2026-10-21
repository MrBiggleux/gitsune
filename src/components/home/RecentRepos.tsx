import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDown,
  ArrowUp,
  Cloud,
  ExternalLink,
  FolderOpen,
  FolderX,
  GitBranch,
  LayoutGrid,
  List,
  Search,
  Server,
  Star,
  StarOff,
  Trash2,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { useAnimations } from '../../hooks/useTheme';
import { backend } from '../../lib/backend';
import { formatTime, hueOf, plural } from '../../lib/format';
import { openRepo } from '../../lib/open';
import type { HostedRepo, ProviderKind, RepoSummary } from '../../lib/types';
import { useRecent, type RecentRepo } from '../../store/recent';
import { useSettings } from '../../store/settings';
import { useTabs } from '../../store/tabs';
import { openMenu } from '../Menu';
import { Avatar } from '../ui';
import { middleEllipsis, shortenPath } from './shared';

type ViewMode = 'grid' | 'list';
const VIEW_KEY = 'gitsune.home.view';

const PROVIDER_LABELS: Record<ProviderKind, string> = {
  github: 'GitHub',
  azure: 'Azure DevOps',
  gitlab: 'GitLab',
  bitbucket: 'Bitbucket',
  generic: 'Git',
};

function readView(): ViewMode {
  try {
    return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid';
  } catch {
    return 'grid';
  }
}

/** Dépôts récents : épinglés puis autres, en grille de cartes ou en liste compacte. */
export function RecentRepos({
  recents,
  summaries,
}: {
  recents: RecentRepo[];
  summaries: Record<string, RepoSummary>;
}) {
  const [filter, setFilter] = useState('');
  // Astuce React : l'initialisation paresseuse (`useState(fonction)`) ne lit le stockage
  // qu'au premier rendu.
  const [view, setView] = useState<ViewMode>(readView);

  const changeView = (mode: ViewMode) => {
    setView(mode);
    try {
      localStorage.setItem(VIEW_KEY, mode);
    } catch {
      // Stockage indisponible : le choix vaut pour cette session seulement.
    }
  };

  const query = filter.trim().toLowerCase();
  const visible = query
    ? recents.filter((r) =>
        [r.name, r.path, summaries[r.path]?.branch ?? ''].some((t) =>
          t.toLowerCase().includes(query),
        ),
      )
    : recents;
  const pinned = visible.filter((r) => r.pinned);
  const others = visible.filter((r) => !r.pinned);

  return (
    <section className="home-card recent-card">
      <header className="home-card-header recent-header">
        <h2>Dépôts récents</h2>
        <div className="recent-tools">
          <label className="recent-search">
            <Search size={14} />
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filtrer…"
              aria-label="Filtrer les dépôts récents"
              onKeyDown={(e) => e.key === 'Escape' && setFilter('')}
            />
            {filter && (
              <button
                type="button"
                className="icon-btn small"
                onClick={() => setFilter('')}
                aria-label="Effacer"
              >
                <X size={13} />
              </button>
            )}
          </label>
          <div className="segmented">
            <button
              type="button"
              className={view === 'grid' ? 'active' : ''}
              onClick={() => changeView('grid')}
              title="Cartes"
              aria-label="Afficher en cartes"
            >
              <LayoutGrid size={14} />
            </button>
            <button
              type="button"
              className={view === 'list' ? 'active' : ''}
              onClick={() => changeView('list')}
              title="Liste compacte"
              aria-label="Afficher en liste"
            >
              <List size={14} />
            </button>
          </div>
        </div>
      </header>

      {visible.length === 0 && (
        <div className="recent-none faint">Aucun dépôt ne correspond à « {filter} ».</div>
      )}
      {pinned.length > 0 && (
        <RepoSection title="Épinglés" repos={pinned} summaries={summaries} view={view} />
      )}
      {others.length > 0 && (
        <RepoSection
          title={pinned.length ? 'Récents' : null}
          repos={others}
          summaries={summaries}
          view={view}
        />
      )}
    </section>
  );
}

function RepoSection({
  title,
  repos,
  summaries,
  view,
}: {
  title: string | null;
  repos: RecentRepo[];
  summaries: Record<string, RepoSummary>;
  view: ViewMode;
}) {
  const animations = useAnimations();
  const openPaths = useTabs((s) => s.tabs.map((t) => t.path).join('\n'));
  return (
    <div className="recent-section">
      {title && <h3 className="recent-section-title">{title}</h3>}
      <div className={view === 'grid' ? 'repo-grid' : 'repo-list'}>
        {/* Astuce React : `layout` anime le déplacement des cartes quand l'ordre change. */}
        <AnimatePresence initial={false}>
          {repos.map((repo) => (
            <motion.div
              key={repo.path}
              layout={animations ? 'position' : false}
              initial={animations ? { opacity: 0, scale: 0.97 } : false}
              animate={{ opacity: 1, scale: 1 }}
              exit={animations ? { opacity: 0, scale: 0.97 } : undefined}
              transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
            >
              <RepoItem
                repo={repo}
                summary={summaries[repo.path]}
                view={view}
                isOpen={openPaths.split('\n').includes(repo.path)}
              />
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}

function repoMenu(repo: RecentRepo, missing: boolean) {
  const { togglePin, remove } = useRecent.getState();
  return [
    !missing && {
      label: 'Ouvrir',
      icon: <ExternalLink size={15} />,
      onClick: () => void openRepo(repo.path),
    },
    {
      label: repo.pinned ? 'Désépingler' : 'Épingler',
      icon: repo.pinned ? <StarOff size={15} /> : <Star size={15} />,
      onClick: () => togglePin(repo.path),
    },
    !missing && {
      label: 'Ouvrir le dossier',
      icon: <FolderOpen size={15} />,
      onClick: () => void backend.openPath(repo.path),
    },
    '-' as const,
    {
      label: 'Retirer de la liste',
      icon: <Trash2 size={15} />,
      danger: true,
      onClick: () => remove(repo.path),
    },
  ];
}

function RepoItem({
  repo,
  summary,
  view,
  isOpen,
}: {
  repo: RecentRepo;
  summary: RepoSummary | undefined;
  view: ViewMode;
  isOpen: boolean;
}) {
  const relative = useSettings((s) => s.relativeDates);
  const { togglePin, remove } = useRecent.getState();
  const missing = summary?.exists === false;
  const path = middleEllipsis(shortenPath(repo.path), view === 'grid' ? 44 : 60);
  const hue = hueOf(repo.name);

  const onOpen = () => {
    if (!missing) void openRepo(repo.path);
  };

  const star = (
    <button
      type="button"
      className={`icon-btn small repo-star${repo.pinned ? ' on' : ''}`}
      title={repo.pinned ? 'Désépingler' : 'Épingler'}
      aria-label={repo.pinned ? 'Désépingler' : 'Épingler'}
      onClick={(e) => {
        e.stopPropagation();
        togglePin(repo.path);
      }}
    >
      <Star size={14} />
    </button>
  );

  const badges = summary && !missing && (
    <span className="repo-badges">
      {summary.branch && (
        <span className="repo-branch" title={`Branche ${summary.branch}`}>
          <GitBranch size={12} />
          <span className="ellipsis">{summary.branch}</span>
        </span>
      )}
      {summary.changes > 0 && (
        <span
          className="badge warn"
          title={plural(summary.changes, 'fichier modifié', 'fichiers modifiés')}
        >
          {summary.changes}
        </span>
      )}
      {summary.ahead > 0 && (
        <span className="badge info" title={`${plural(summary.ahead, 'commit')} à pousser`}>
          <ArrowUp size={11} />
          {summary.ahead}
        </span>
      )}
      {summary.behind > 0 && (
        <span className="badge accent" title={`${plural(summary.behind, 'commit')} à tirer`}>
          <ArrowDown size={11} />
          {summary.behind}
        </span>
      )}
    </span>
  );

  if (view === 'list') {
    return (
      <div
        role="button"
        tabIndex={0}
        className={`repo-row${missing ? ' missing' : ''}`}
        onClick={onOpen}
        onKeyDown={(e) => e.key === 'Enter' && onOpen()}
        onContextMenu={(e) => openMenu(e, repoMenu(repo, missing))}
        title={repo.path}
      >
        <span className="repo-icon small" style={{ '--hue': hue } as React.CSSProperties}>
          {missing ? <FolderX size={13} /> : repo.name.charAt(0).toUpperCase()}
        </span>
        <span className="repo-row-name ellipsis">
          {repo.name}
          {isOpen && <span className="repo-open-dot" title="Ouvert dans un onglet" />}
        </span>
        <span className="repo-row-path ellipsis faint">
          {missing ? 'Dossier introuvable' : path}
        </span>
        {badges}
        <span className="repo-row-time faint">
          {summary?.lastCommit ? formatTime(summary.lastCommit.time, relative) : ''}
        </span>
        {star}
      </div>
    );
  }

  return (
    <div
      role="button"
      tabIndex={0}
      className={`repo-card${missing ? ' missing' : ''}`}
      onClick={onOpen}
      onKeyDown={(e) => e.key === 'Enter' && onOpen()}
      onContextMenu={(e) => openMenu(e, repoMenu(repo, missing))}
    >
      <div className="repo-card-head">
        <span className="repo-icon" style={{ '--hue': hue } as React.CSSProperties}>
          {missing ? <FolderX size={16} /> : repo.name.charAt(0).toUpperCase()}
        </span>
        <div className="grow">
          <div className="repo-card-name ellipsis">
            {repo.name}
            {isOpen && <span className="repo-open-dot" title="Ouvert dans un onglet" />}
          </div>
          <div className="repo-card-path ellipsis" title={repo.path}>
            {path}
          </div>
        </div>
        {star}
      </div>

      {missing ? (
        <div className="repo-missing">
          <span>Dossier introuvable</span>
          <button
            type="button"
            className="btn small"
            onClick={(e) => {
              e.stopPropagation();
              remove(repo.path);
            }}
          >
            <Trash2 size={13} />
            Retirer
          </button>
        </div>
      ) : (
        <>
          <div className="repo-card-meta">
            {badges ?? <span className="skeleton repo-skeleton" />}
            {summary?.hosted && <HostedPill hosted={summary.hosted} />}
          </div>
          <div className="repo-card-commit">
            {summary?.lastCommit ? (
              <>
                <Avatar name={summary.lastCommit.author} size={18} />
                <span className="ellipsis grow" title={summary.lastCommit.summary}>
                  {summary.lastCommit.summary}
                </span>
                <span className="faint repo-card-time">
                  {formatTime(summary.lastCommit.time, relative)}
                </span>
              </>
            ) : summary ? (
              <span className="faint">Aucun commit</span>
            ) : (
              <span className="skeleton repo-skeleton wide" />
            )}
          </div>
        </>
      )}
    </div>
  );
}

function HostedPill({ hosted }: { hosted: HostedRepo }) {
  const Icon = hosted.provider === 'generic' ? Server : Cloud;
  return (
    <span
      className={`hosted-pill ${hosted.provider}`}
      title={`${hosted.host} · ${hosted.owner}/${hosted.name}`}
    >
      <Icon size={12} />
      {PROVIDER_LABELS[hosted.provider]}
    </span>
  );
}
