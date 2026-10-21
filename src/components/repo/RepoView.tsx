import { AnimatePresence, motion } from 'motion/react';
import { FolderX, PanelLeft, PanelRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useWidth } from '../../hooks/useWidth';
import { useT } from '../../i18n';
import { git, repoAccount } from '../../lib/actions';
import { backend } from '../../lib/backend';
import { PANELS, useLayout } from '../../store/layout';
import { useRecent } from '../../store/recent';
import { useRepo, useRepos } from '../../store/repos';
import { useSettings } from '../../store/settings';
import { useTabs } from '../../store/tabs';
import { Splitter } from '../Splitter';
import { RepoStatsView } from './RepoStatsView';
import { Empty, Spinner } from '../ui';
import { CommitGraph } from './CommitGraph';
import { ConflictView } from './ConflictView';
import { DetailsPanel } from './DetailsPanel';
import { DiffView } from './DiffView';
import { OperationBanner } from './OperationBanner';
import { PullRequests } from './PullRequests';
import { Sidebar } from './Sidebar';
import { Toolbar } from './Toolbar';

/** Largeur minimale de la zone centrale : en dessous, les panneaux passent en superposition. */
const CENTER_MIN = 260;

/**
 * Vue d'un dépôt : barre d'outils, branches à gauche, graphe (ou diff, conflits, PR) au
 * centre, détails du commit ou indexation à droite. Sur écran étroit, les panneaux
 * latéraux s'ouvrent par-dessus le centre.
 */
export function RepoView({ path }: { path: string }) {
  const t = useT();
  const repo = useRepo(path);
  const ref = useRef<HTMLDivElement>(null);
  const width = useWidth(ref);
  const autoFetch = useSettings((s) => s.autoFetchMinutes);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  // Panneaux redimensionnables. Le panneau de droite s'élargit librement : la barre des
  // branches lui cède la place (elle rétrécit jusqu'à sa largeur minimale, sans perdre la
  // largeur choisie), puis passe en superposition ; les détails y passent en dernier.
  const sidebarPreferred = useLayout((s) => s.sizes.sidebar);
  const detailsWidth = useLayout((s) => s.sizes.details);
  const narrowDetails = width > 0 && width < detailsWidth + CENTER_MIN;
  const sidebarRoom = width - (narrowDetails ? 0 : detailsWidth) - CENTER_MIN;
  const narrowSidebar = width > 0 && sidebarRoom < PANELS.sidebar.min;
  const sidebarWidth = width > 0 ? Math.min(sidebarPreferred, sidebarRoom) : sidebarPreferred;
  // La zone centrale garde sa largeur minimale ; seule la barre des branches la borne.
  const sidebarMax = sidebarRoom;
  const detailsMax = width - CENTER_MIN;

  // Premier affichage : chargement, surveillance des fichiers, récupération des remotes.
  useEffect(() => {
    const repos = useRepos.getState();
    if (!repos.repos[path]) {
      void repos.load(path).then(() => {
        const r = useRepos.getState().repos[path];
        if (r?.info) useRecent.getState().touch(path, r.info.name);
        if (r?.info?.remotes.length && useSettings.getState().autoFetchMinutes > 0) {
          void git.fetch(path, true);
        }
        // Pull requests en arrière-plan, pour la barre latérale et la barre d'outils.
        if (
          r?.info?.remotes.some((remote) => remote.hosted && remote.hosted.provider !== 'generic')
        ) {
          void useRepos.getState().loadPullRequests(path, repoAccount(path));
        }
      });
    } else {
      // Retour sur un onglet : il a pu changer en arrière-plan (fetch, autre outil).
      void repos.refresh(path);
    }
    void backend.watch(path).catch(() => undefined);
    return () => void backend.unwatch(path).catch(() => undefined);
  }, [path]);

  // Récupération périodique (silencieuse).
  useEffect(() => {
    if (!autoFetch) return;
    const timer = setInterval(() => {
      const r = useRepos.getState().repos[path];
      if (r?.info?.remotes.length && Date.now() - r.lastFetch > autoFetch * 60_000 - 5000) {
        void git.fetch(path, true);
      }
    }, 60_000);
    return () => clearInterval(timer);
  }, [path, autoFetch]);

  // Sur écran étroit, les détails s'ouvrent quand l'utilisateur choisit un autre commit
  // (pas au chargement). Astuce React : une ref garde une valeur entre deux rendus sans en
  // provoquer un nouveau.
  const selection = repo?.selection;
  const selectionKey = selection ? (selection.kind === 'wip' ? 'wip' : selection.id) : '';
  const lastSelection = useRef('');
  useEffect(() => {
    if (
      lastSelection.current &&
      lastSelection.current !== selectionKey &&
      narrowDetails &&
      selectionKey
    ) {
      setDetailsOpen(true);
    }
    lastSelection.current = selectionKey;
  }, [narrowDetails, selectionKey]);

  if (!repo || (repo.loading && !repo.info)) {
    return (
      <div className="repo-loading" ref={ref}>
        <Spinner size={22} />
      </div>
    );
  }
  if (repo.error && !repo.info) {
    return (
      <div ref={ref} className="repo-error">
        <Empty icon={<FolderX size={40} />} title={t('repo.view.openFailed')}>
          <p className="mono">{path}</p>
          <p>{repo.error}</p>
          <div className="row-gap">
            <button
              type="button"
              className="btn"
              onClick={() => void useRepos.getState().load(path)}
            >
              {t('repo.view.retry')}
            </button>
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                const tabs = useTabs.getState();
                const tab = tabs.tabs.find((t) => t.path === path);
                if (tab) tabs.close(tab.id);
                useRecent.getState().remove(path);
                useRepos.getState().forget(path);
              }}
            >
              {t('repo.view.closeAndForget')}
            </button>
          </div>
        </Empty>
      </div>
    );
  }

  const view = repo.view;
  const center =
    view.kind === 'diff' ? (
      <DiffView path={path} target={view.target} />
    ) : view.kind === 'conflicts' ? (
      <ConflictView path={path} initialFile={view.file} />
    ) : view.kind === 'prs' ? (
      <PullRequests path={path} />
    ) : view.kind === 'stats' ? (
      <RepoStatsView path={path} />
    ) : (
      <CommitGraph path={path} />
    );

  const sidebar = <Sidebar path={path} onNavigate={() => narrowSidebar && setSidebarOpen(false)} />;
  const details = <DetailsPanel path={path} />;

  return (
    <div className="repo" ref={ref}>
      <Toolbar
        path={path}
        leading={
          narrowSidebar && (
            <button
              type="button"
              className={`icon-btn${sidebarOpen ? ' active' : ''}`}
              title={t('repo.view.branches')}
              onClick={() => setSidebarOpen((o) => !o)}
            >
              <PanelLeft size={17} />
            </button>
          )
        }
        trailing={
          narrowDetails && (
            <button
              type="button"
              className={`icon-btn${detailsOpen ? ' active' : ''}`}
              title={t('repo.view.details')}
              onClick={() => setDetailsOpen((o) => !o)}
            >
              <PanelRight size={17} />
            </button>
          )
        }
      />
      <OperationBanner path={path} />
      <div className="repo-body">
        {!narrowSidebar && (
          <>
            <aside className="repo-sidebar" style={{ width: sidebarWidth }}>
              {sidebar}
            </aside>
            <Splitter panel="sidebar" edge="end" max={sidebarMax} current={sidebarWidth} />
          </>
        )}
        <section className="repo-center">{center}</section>
        {!narrowDetails && (
          <>
            <Splitter panel="details" edge="start" max={detailsMax} />
            <aside className="repo-details" style={{ width: detailsWidth }}>
              {details}
            </aside>
          </>
        )}

        <AnimatePresence>
          {narrowSidebar && sidebarOpen && (
            <Overlay
              key="sidebar"
              side="left"
              width={sidebarPreferred}
              onClose={() => setSidebarOpen(false)}
            >
              {sidebar}
            </Overlay>
          )}
          {narrowDetails && detailsOpen && (
            <Overlay
              key="details"
              side="right"
              width={detailsWidth}
              onClose={() => setDetailsOpen(false)}
            >
              {details}
            </Overlay>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

/** Panneau latéral en superposition (écrans étroits). */
function Overlay({
  side,
  width,
  onClose,
  children,
}: {
  side: 'left' | 'right';
  /** Largeur choisie pour le panneau (bornée à 92 % de la vue). */
  width: number;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const x = side === 'left' ? '-100%' : '100%';
  return (
    <>
      <motion.div
        className="repo-overlay-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
      />
      <motion.aside
        className={`repo-overlay ${side}`}
        style={{ width: `min(${width}px, 92%)` }}
        initial={{ x }}
        animate={{ x: 0 }}
        exit={{ x }}
        transition={{ type: 'spring', stiffness: 380, damping: 36 }}
      >
        {children}
      </motion.aside>
    </>
  );
}
