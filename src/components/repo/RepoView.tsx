import { AnimatePresence, motion } from 'motion/react';
import {
  FolderX,
  GitCommitVertical,
  PanelBottom,
  PanelBottomOpen,
  PanelLeft,
  PanelLeftOpen,
  PanelRight,
  PanelRightOpen,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useHeight } from '../../hooks/useHeight';
import { useWidth } from '../../hooks/useWidth';
import { useT } from '../../i18n';
import { accountOf, git } from '../../lib/actions';
import { backend } from '../../lib/backend';
import { supportsIssues } from '../../lib/issues';
import { formatShortcut } from '../../lib/shortcuts';
import { PANELS, TOGGLE_PANEL_EVENT, useLayout, type PanelCommand } from '../../store/layout';
import { useRecent } from '../../store/recent';
import { useRepos } from '../../store/repos';
import { useSettings } from '../../store/settings';
import { exclusiveFetch } from '../../store/tabStatus';
import { autoFetchMinutesOf, useRepoSettings } from '../../store/repoSettings';
import { attempt } from '../../store/toasts';
import { useTabs } from '../../store/tabs';
import { Splitter } from '../Splitter';
import { Empty, Spinner } from '../ui';
import { CommitGraph } from './CommitGraph';
import { DetailsPanel } from './DetailsPanel';
import { DiffView } from './DiffView';
import { OperationBanner } from './OperationBanner';
import { HooksBanner } from './HooksBanner';
import { SourcesBanner } from './SourcesBanner';
import { UpstreamGoneBanner } from './UpstreamGoneBanner';
import { RepairBanner } from './RepairBanner';
// Vues lourdes ou rares : chargées à la demande.
import {
  AgentsView,
  BlameView,
  FileHistoryView,
  CompareView,
  ConflictView,
  IssuesView,
  PrReview,
  SecurityView,
  ReadmeView,
  ExplorerView,
  PullRequests,
  RepoStatsView,
  AssistantPanel,
} from '../LazyViews';
import { useAssistantBusy } from '../../store/assistant';
import { assistantAllowed, useAssistantAllowed } from '../../store/aiPolicy';
import { useIssues } from '../../store/issues';
import { useIssueTitles } from '../../store/issueTitles';
import { Sidebar } from './Sidebar';
import { Toolbar } from './Toolbar';

/** Largeur minimale de la zone centrale : en dessous, les panneaux passent en superposition. */
const CENTER_MIN = 260;
/**
 * Hauteur minimale du graphe quand les détails sont en bas : en dessous (fenêtre trop
 * basse), ils repassent à droite.
 */
const CENTER_MIN_HEIGHT = 200;

// Dernière tentative de fetch automatique par dépôt : après un échec (hôte SSH injoignable,
// clé refusée…), le suivant attend l'intervalle entier au lieu de repartir chaque minute.
const autoFetchTried = new Map<string, number>();

/**
 * Fetch automatique (silencieux) du dépôt de l'onglet actif. Un seul à la fois par dépôt,
 * y compris avec le fetch d'arrière-plan : la fenêtre qui revient (`focus` puis
 * `visibilitychange`), le fetch d'ouverture ou un fetch commencé quand l'onglet était
 * inactif n'en lancent pas un second.
 */
async function autoFetch(path: string) {
  autoFetchTried.set(path, Date.now());
  await exclusiveFetch(path, () => git.fetch(path, true));
}

/**
 * Vue d'un dépôt : barre d'outils, branches à gauche, graphe (ou diff, conflits, PR) au
 * centre, détails du commit ou indexation à droite. Sur écran étroit, les panneaux
 * latéraux s'ouvrent par-dessus le centre.
 */
export function RepoView({ path }: { path: string }) {
  const t = useT();
  // Seuls les champs affichés ici : sélectionner un commit (détail chargé ensuite) ne
  // redessine pas toute la vue du dépôt. Astuce React : `useShallow` compare l'objet
  // renvoyé champ par champ, au lieu de sa référence (nouvelle à chaque appel).
  const repo = useRepos(
    useShallow((s) => {
      const r = s.repos[path];
      if (!r) return null;
      const selection = r.selection;
      return {
        loading: r.loading,
        info: !!r.info,
        error: r.error,
        errorCode: r.errorCode,
        view: r.view,
        changes: r.info?.changes ?? 0,
        selectionKind: selection?.kind ?? null,
        selectionKey: selection ? (selection.kind === 'wip' ? 'wip' : selection.id) : '',
      };
    }),
  );
  const ref = useRef<HTMLDivElement>(null);
  const width = useWidth(ref);
  // Récupération automatique : intervalle du dépôt (ou désactivée), sinon le réglage global.
  const globalAutoFetch = useSettings((s) => s.autoFetchMinutes);
  const autoFetchMinutes =
    useRepoSettings((s) => s.infos[path]?.effective.autoFetch) ?? globalAutoFetch;
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  // Fonction stable : la barre latérale (memo) ne se re-rend pas à chaque sélection.
  const closeSidebar = useCallback(() => setSidebarOpen(false), []);
  // Panneaux redimensionnables. Le panneau de droite s'élargit librement : la barre des
  // branches lui cède la place (elle rétrécit jusqu'à sa largeur minimale, sans perdre la
  // largeur choisie), puis passe en superposition ; les détails y passent en dernier.
  const sidebarPreferred = useLayout((s) => s.sizes.sidebar);
  const detailsWidth = useLayout((s) => s.sizes.details);
  // Détails en bas (réglage) : sous le graphe, sur toute la largeur, hauteur choisie au
  // séparateur et bornée à la place, le graphe gardant sa hauteur minimale ; fenêtre trop
  // basse : à droite, comme d'habitude.
  const detailsPosition = useSettings((s) => s.detailsPosition);
  const detailsHeight = useLayout((s) => s.sizes.detailsBottom);
  const [bodyRef, bodyHeight] = useHeight<HTMLDivElement>();
  const bottom =
    detailsPosition === 'bottom' &&
    (bodyHeight === 0 || bodyHeight >= PANELS.detailsBottom.min + CENTER_MIN_HEIGHT);
  const bottomMax = bodyHeight > 0 ? bodyHeight - CENTER_MIN_HEIGHT : undefined;
  const bottomHeight = bottomMax === undefined ? detailsHeight : Math.min(detailsHeight, bottomMax);
  // Panneaux masqués par l'utilisateur (bouton, raccourci, palette) : la zone centrale
  // prend toute la place ; sur écran étroit, le bouton ouvre la superposition à la place.
  const hidden = useLayout((s) => s.hidden);
  // Assistant (agents de code), tout à droite, avec les fonctions IA : il prend sa place en
  // premier (on vient de l'ouvrir) ; trop étroit, il s'ouvre par-dessus.
  // Assistant permis : fonctions IA activées et règle du poste (`GITSUNE_AI`).
  const assistantOk = useAssistantAllowed();
  const assistantBusy = useAssistantBusy(path);
  const assistantWidth = useLayout((s) => s.sizes.assistant);
  const assistantOpen = assistantOk && !hidden.assistant;
  const narrowAssistant = assistantOpen && width > 0 && width < assistantWidth + CENTER_MIN;
  const assistantRoom = assistantOpen && !narrowAssistant ? assistantWidth : 0;
  const narrowDetails = !bottom && width > 0 && width - assistantRoom < detailsWidth + CENTER_MIN;
  const showDetails = !narrowDetails && !hidden.details;
  const sidebarRoom =
    width - assistantRoom - (showDetails && !bottom ? detailsWidth : 0) - CENTER_MIN;
  const narrowSidebar = width > 0 && sidebarRoom < PANELS.sidebar.min;
  const showSidebar = !narrowSidebar && !hidden.sidebar;
  const onChanges = repo?.selectionKind === 'wip' && (narrowDetails ? detailsOpen : showDetails);
  const sidebarWidth = width > 0 ? Math.min(sidebarPreferred, sidebarRoom) : sidebarPreferred;
  // La zone centrale garde sa largeur minimale ; seule la barre des branches la borne.
  const sidebarMax = sidebarRoom;
  const detailsMax = width - assistantRoom - CENTER_MIN;
  const assistantMax = width - (showDetails && !bottom ? detailsWidth : 0) - CENTER_MIN;
  const closeAssistant = useCallback(() => {
    if (!useLayout.getState().hidden.assistant) useLayout.getState().toggle('assistant');
  }, []);

  // Afficher / masquer un panneau : superposition sur écran étroit, sinon réglage mémorisé.
  // Astuce React : une ref garde la version à jour de la fonction pour l'écouteur posé
  // une seule fois, sans le réabonner à chaque rendu.
  const togglePanel = (panel: PanelCommand) => {
    if (panel === 'changes') showChanges();
    else if (panel === 'details' && narrowDetails) setDetailsOpen((o) => !o);
    else if (panel === 'sidebar' && narrowSidebar) setSidebarOpen((o) => !o);
    else useLayout.getState().toggle(panel);
  };
  // Modifications en cours (staging, commit) dans le panneau de droite, affiché au besoin.
  const showChanges = () => {
    useRepos.getState().select(path, { kind: 'wip' });
    if (narrowDetails) setDetailsOpen(true);
    else if (hidden.details) useLayout.getState().toggle('details');
  };
  const toggleRef = useRef(togglePanel);
  useEffect(() => {
    toggleRef.current = togglePanel;
  });
  useEffect(() => {
    const onToggle = (e: Event) => toggleRef.current((e as CustomEvent<PanelCommand>).detail);
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === 'b' && !e.shiftKey) toggleRef.current(e.altKey ? 'details' : 'sidebar');
      else if (key === 'a' && e.shiftKey && !e.altKey && assistantAllowed())
        toggleRef.current('assistant');
      else if (key === 'm' && e.shiftKey && !e.altKey) toggleRef.current('changes');
      else return;
      e.preventDefault();
    };
    window.addEventListener(TOGGLE_PANEL_EVENT, onToggle);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener(TOGGLE_PANEL_EVENT, onToggle);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  // Premier affichage : chargement, surveillance des fichiers, récupération des remotes.
  useEffect(() => {
    const repos = useRepos.getState();
    if (!repos.repos[path]) {
      void repos.load(path).then(() => {
        const r = useRepos.getState().repos[path];
        if (r?.info) useRecent.getState().touch(path, r.info.name);
        if (r?.info?.remotes.length && autoFetchMinutesOf(path) > 0) void autoFetch(path);
        // Pull requests en arrière-plan, pour la barre latérale et la barre d'outils.
        if (
          r?.info?.remotes.some((remote) => remote.hosted && remote.hosted.provider !== 'generic')
        ) {
          void accountOf(path).then((id) => useRepos.getState().loadPullRequests(path, id));
        }
        // Issues ouvertes : compteur de la barre d'outils, barre latérale.
        if (r?.info?.remotes.some((remote) => supportsIssues(remote.hosted?.provider))) {
          void useIssues.getState().loadOpen(path);
        }
      });
    } else {
      // Retour sur un onglet : il a pu changer en arrière-plan (fetch, autre outil).
      void repos.refresh(path);
    }
    void backend.watch(path).catch(() => undefined);
    return () => void backend.unwatch(path).catch(() => undefined);
  }, [path]);

  // Récupération périodique (silencieuse), rattrapée au retour sur la fenêtre : réduite ou
  // masquée, la webview a pu ralentir les minuteries et laisser passer l'échéance.
  useEffect(() => {
    if (!autoFetchMinutes) return;
    const check = () => {
      const r = useRepos.getState().repos[path];
      const last = Math.max(r?.lastFetch ?? 0, autoFetchTried.get(path) ?? 0);
      if (r?.info?.remotes.length && Date.now() - last > autoFetchMinutes * 60_000 - 5000)
        void autoFetch(path);
    };
    const onVisible = () => document.visibilityState === 'visible' && check();
    const timer = setInterval(check, 60_000);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [path, autoFetchMinutes]);

  // Sur écran étroit, les détails s'ouvrent quand l'utilisateur choisit un autre commit
  // (pas au chargement). Astuce React : une ref garde une valeur entre deux rendus sans en
  // provoquer un nouveau.
  const selectionKey = repo?.selectionKey ?? '';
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
          {repo.errorCode === 'dubiousOwnership' && (
            <>
              <p className="faint repo-error-hint">{t('repo.view.ownershipHint')}</p>
              <button
                type="button"
                className="btn primary"
                onClick={async () => {
                  const ok = await attempt(t('repo.view.trustFailed'), () =>
                    backend.trustRepository(path).then(() => true),
                  );
                  if (ok) await useRepos.getState().load(path);
                }}
              >
                <ShieldCheck size={15} /> {t('repo.view.trust')}
              </button>
            </>
          )}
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
                useIssues.getState().forget(path);
                useIssueTitles.getState().forget(path);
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
  const lazyView =
    view.kind === 'conflicts' ? (
      <ConflictView path={path} initialFile={view.file} />
    ) : view.kind === 'prs' ? (
      <PullRequests path={path} />
    ) : view.kind === 'pr-review' ? (
      <PrReview key={view.number} path={path} number={view.number} />
    ) : view.kind === 'issues' ? (
      <IssuesView path={path} />
    ) : view.kind === 'security' ? (
      <SecurityView path={path} />
    ) : view.kind === 'stats' ? (
      <RepoStatsView path={path} />
    ) : view.kind === 'agents' ? (
      <AgentsView path={path} />
    ) : view.kind === 'blame' ? (
      <BlameView
        key={`${view.file}@${view.rev ?? ''}`}
        path={path}
        file={view.file}
        rev={view.rev}
        line={view.line}
      />
    ) : view.kind === 'history' ? (
      <FileHistoryView key={view.file} path={path} file={view.file} />
    ) : view.kind === 'compare' ? (
      <CompareView
        key={`${view.from}\u0000${view.to}`}
        path={path}
        from={view.from}
        to={view.to}
        mode={view.mode}
      />
    ) : view.kind === 'readme' ? (
      <ReadmeView key={view.file ?? ''} path={path} file={view.file} />
    ) : view.kind === 'explorer' ? (
      // Autre révision : arbre relu de zéro (clé) ; autre fichier : l'arbre reste.
      <ExplorerView key={view.rev ?? ''} path={path} rev={view.rev} file={view.file} />
    ) : null;
  // Détails en bas : le diff d'un fichier (commit, modifications en cours) s'y affiche, le
  // graphe reste au centre ; celui d'une comparaison garde sa place au centre.
  const diffBelow = bottom && showDetails && view.kind === 'diff' && view.target.kind !== 'range';
  const center = lazyView ? (
    <Suspense fallback={null}>{lazyView}</Suspense>
  ) : view.kind === 'diff' && !diffBelow ? (
    <DiffView path={path} target={view.target} />
  ) : (
    <CommitGraph path={path} />
  );

  const sidebar = <Sidebar path={path} onNavigate={narrowSidebar ? closeSidebar : undefined} />;
  const details = <DetailsPanel path={path} />;
  const DetailsIcon = bottom
    ? showDetails
      ? PanelBottom
      : PanelBottomOpen
    : narrowDetails || showDetails
      ? PanelRight
      : PanelRightOpen;

  return (
    <div className="repo" ref={ref}>
      <Toolbar
        path={path}
        leading={
          <button
            type="button"
            className={`icon-btn${(narrowSidebar ? sidebarOpen : showSidebar) ? ' active' : ''}`}
            title={`${t('repo.view.toggleBranches')} (${formatShortcut({ mod: true, key: 'B' }, t)})`}
            aria-pressed={narrowSidebar ? sidebarOpen : showSidebar}
            onClick={() => togglePanel('sidebar')}
          >
            {narrowSidebar || showSidebar ? <PanelLeft size={17} /> : <PanelLeftOpen size={17} />}
          </button>
        }
        trailing={
          <>
            {assistantOk && (
              <button
                type="button"
                className={`icon-btn assistant-btn${assistantOpen ? ' active' : ''}${assistantBusy ? ' busy' : ''}`}
                title={`${t('assistant.toggle')} (${formatShortcut({ mod: true, shift: true, key: 'A' }, t)})`}
                aria-pressed={assistantOpen}
                onClick={() => togglePanel('assistant')}
              >
                <Sparkles size={17} />
              </button>
            )}
            <button
              type="button"
              className={`icon-btn changes-btn${onChanges ? ' active' : ''}`}
              title={`${t('repo.view.goToChanges')} (${formatShortcut({ mod: true, shift: true, key: 'M' }, t)})`}
              aria-pressed={onChanges}
              onClick={showChanges}
            >
              <GitCommitVertical size={17} />
              {!!repo?.changes && (
                <span className="tool-count neutral">
                  <span className="badge-num">{repo.changes > 99 ? '99+' : repo.changes}</span>
                </span>
              )}
            </button>
            <button
              type="button"
              className={`icon-btn${(narrowDetails ? detailsOpen : showDetails) ? ' active' : ''}`}
              title={`${t('repo.view.toggleDetails')} (${formatShortcut({ mod: true, alt: true, key: 'B' }, t)})`}
              aria-pressed={narrowDetails ? detailsOpen : showDetails}
              onClick={() => togglePanel('details')}
            >
              <DetailsIcon size={17} />
            </button>
          </>
        }
      />
      <OperationBanner path={path} />
      <RepairBanner path={path} />
      <UpstreamGoneBanner path={path} />
      <HooksBanner path={path} />
      <SourcesBanner path={path} />
      <div className="repo-body" ref={bodyRef}>
        {showSidebar && (
          <>
            <aside className="repo-sidebar" style={{ width: sidebarWidth }}>
              {sidebar}
            </aside>
            <Splitter panel="sidebar" edge="end" max={sidebarMax} current={sidebarWidth} />
          </>
        )}
        {bottom ? (
          <div className="repo-main">
            <section className="repo-center">{center}</section>
            {showDetails && (
              <>
                <Splitter
                  panel="detailsBottom"
                  edge="start"
                  orientation="horizontal"
                  max={bottomMax}
                  current={bottomHeight}
                />
                <section className="repo-details-bottom" style={{ height: bottomHeight }}>
                  <DetailsPanel path={path} below />
                </section>
              </>
            )}
          </div>
        ) : (
          <>
            <section className="repo-center">{center}</section>
            {showDetails && (
              <>
                <Splitter panel="details" edge="start" max={detailsMax} />
                <aside className="repo-details" style={{ width: detailsWidth }}>
                  {details}
                </aside>
              </>
            )}
          </>
        )}

        {assistantOpen && !narrowAssistant && (
          <>
            <Splitter panel="assistant" edge="start" max={assistantMax} current={assistantWidth} />
            <aside className="repo-assistant" style={{ width: assistantWidth }}>
              <Suspense fallback={null}>
                <AssistantPanel path={path} onClose={closeAssistant} />
              </Suspense>
            </aside>
          </>
        )}

        <AnimatePresence>
          {narrowAssistant && (
            <Overlay key="assistant" side="right" width={assistantWidth} onClose={closeAssistant}>
              <Suspense fallback={null}>
                <AssistantPanel path={path} onClose={closeAssistant} />
              </Suspense>
            </Overlay>
          )}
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
