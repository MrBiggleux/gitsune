import { create } from 'zustand';
import { isEngineError } from '../i18n/errors';
import { backend } from '../lib/backend';
import { sameValue } from '../lib/equal';
import {
  RELOAD_ALL,
  RELOAD_STATUS,
  isCovered,
  mergeNeeds,
  needOf,
  watchDelay,
  type ReloadNeed,
  type ReloadStarts,
} from '../lib/repoChange';
import type {
  CommitDetail,
  CommitSummary,
  DiffTarget,
  FlowConfig,
  LfsInfo,
  PrFilter,
  PullRequestList,
  RefInfo,
  RepoChange,
  RepoInfo,
  StashInfo,
  WorkingStatus,
  CompareMode,
} from '../lib/types';
import { isBusy } from './operations';
import { useFileChanges } from './fileChanges';
import { ALL_BRANCHES, scopeBranch, scopeOf, useGraphScope, type GraphScope } from './graphScope';
import { hiddenPatternsOf, useRepoSettings } from './repoSettings';
import { useSettings } from './settings';
import { errorText } from './toasts';
import { useWorkspaces } from './workspaces';

/** Commits chargés par page dans le graphe (défilement infini : page suivante à l'approche du bas). */
export const PAGE_SIZE = 1500;
/** Première page, plus courte : le graphe s'affiche plus tôt, la suite vient juste après. */
export const FIRST_PAGE = 300;

export type Selection = { kind: 'wip' } | { kind: 'commit'; id: string } | null;

/** Contenu de la zone centrale d'un dépôt. */
export type CenterView =
  | { kind: 'graph' }
  | { kind: 'diff'; target: DiffTarget }
  | { kind: 'conflicts'; file: string | null }
  | { kind: 'prs' }
  /** Relecture d'une pull request (fichiers, discussions, revue). */
  | { kind: 'pr-review'; number: number }
  | { kind: 'issues' }
  /** Sécurité : alertes GitHub Advanced Security et fichiers SARIF. */
  | { kind: 'security' }
  | { kind: 'stats' }
  /** Agents cloud : tâches Copilot, sessions Claude Code. */
  | { kind: 'agents' }
  /** Blame d'un fichier (copie de travail si `rev` est nul), ligne à montrer. */
  | { kind: 'blame'; file: string; rev: string | null; line?: number }
  /** Commits qui modifient un fichier. */
  | { kind: 'history'; file: string }
  /** Comparaison de deux révisions (branches, tags, commits, stashs). */
  | { kind: 'compare'; from: string; to: string; mode: CompareMode }
  /** README du dépôt, ou un Markdown qu'il cite (`file`, relatif au dépôt). */
  | { kind: 'readme'; file: string | null }
  /**
   * Explorateur : arbre des fichiers de la révision `rev` (branche, tag, commit ; `null` :
   * HEAD) et contenu du fichier `file`.
   */
  | { kind: 'explorer'; rev: string | null; file: string | null };

export interface RepoData {
  path: string;
  info: RepoInfo | null;
  /** Erreur d'ouverture (dossier supprimé, pas un dépôt…). */
  error: string | null;
  /** Code de cette erreur (`dubiousOwnership` : propriétaire différent, voir RepoView). */
  errorCode?: string;
  loading: boolean;
  refs: RefInfo[];
  commits: CommitSummary[];
  hasMore: boolean;
  stashes: StashInfo[];
  status: WorkingStatus | null;
  selection: Selection;
  detail: CommitDetail | null;
  view: CenterView;
  /** PR ouvertes (barre latérale, compteur de la barre d'outils, vue des PR). */
  prs: PullRequestList | null;
  /** Vue des PR : filtre choisi, et PR fermées ou toutes s'il n'est pas « open ». */
  prFilter: PrFilter;
  otherPrs: PullRequestList | null;
  /** PR à montrer à l'ouverture de la vue (depuis une mention dans un commit). */
  prFocus: { number: number; url: string } | null;
  prsLoading: boolean;
  flow: FlowConfig | null;
  lfs: LfsInfo | null;
  /** Dernière récupération des remotes (ms). */
  lastFetch: number;
}

const empty = (path: string): RepoData => ({
  path,
  info: null,
  error: null,
  loading: true,
  refs: [],
  commits: [],
  hasMore: false,
  stashes: [],
  status: null,
  selection: null,
  detail: null,
  view: { kind: 'graph' },
  prs: null,
  prFilter: 'open',
  otherPrs: null,
  prFocus: null,
  prsLoading: false,
  flow: null,
  lfs: null,
  lastFetch: 0,
});

interface ReposState {
  repos: Record<string, RepoData>;
  /** Charge tout le dépôt (premier affichage). */
  load: (path: string) => Promise<void>;
  /** Recharge l'état après une opération (garde la sélection et le nombre de commits). */
  refresh: (path: string) => Promise<void>;
  /**
   * Recharge seulement l'état de la copie de travail, après une opération qui ne touche ni
   * HEAD, ni les références, ni les remises (indexer, désindexer, abandonner, résoudre un
   * conflit, `.gitignore`) : les branches et leurs compteurs ne sont pas relus pour rien.
   */
  refreshStatus: (path: string) => Promise<void>;
  /**
   * Changement signalé par la surveillance des fichiers : ne relit que ce qui a pu changer,
   * rien s'il est déjà couvert par un rechargement plus récent.
   */
  changed: (change: RepoChange) => void;
  loadMore: (path: string) => Promise<void>;
  select: (path: string, selection: Selection) => void;
  setView: (path: string, view: CenterView) => void;
  loadPullRequests: (path: string, accountId?: string, filter?: PrFilter) => Promise<void>;
  refreshExtras: (path: string) => Promise<void>;
  patch: (path: string, patch: Partial<RepoData>) => void;
  forget: (path: string) => void;
  /** Change la portée du graphe (toutes les branches, courante, une branche) et recharge. */
  setGraphScope: (path: string, scope: GraphScope) => Promise<void>;
}

/**
 * Historique selon la portée du graphe. Une branche choisie qui n'existe plus (supprimée,
 * renommée) ramène à toutes les branches ; un dépôt vide (HEAD sans commit) aussi, sans
 * oublier la portée « branche courante ».
 */
async function logInScope(
  path: string,
  options: { skip: number; limit: number; includeStashes: boolean },
) {
  const scope = scopeOf(path);
  const branch = scopeBranch(scope);
  // Branches masquées (paramètres du dépôt) : hors du graphe, sauf si on les montre.
  const hidden = hiddenPatternsOf(path);
  try {
    return await backend.log(path, { ...options, branch, hidden });
  } catch (error) {
    if (!branch || !isEngineError(error) || error.code !== 'refNotFound') throw error;
    if (scope.kind === 'branch') useGraphScope.getState().set(path, ALL_BRANCHES);
    return backend.log(path, { ...options, hidden });
  }
}

// Dernier rechargement lancé par dépôt : une réponse plus ancienne est ignorée.
const generations = new Map<string, number>();
// Clé de l'historique affiché par dépôt (voir `historyKey`).
const logKeys = new Map<string, string>();
// Rechargement en cours et rechargement reporté par dépôt (voir `queueRefresh`).
const running = new Map<string, Promise<void>>();
interface Pending {
  need: ReloadNeed;
  /** Demandé seulement par la surveillance : espacé selon le coût des rechargements. */
  watcherOnly: boolean;
  /** Fin anticipée de l'attente (une opération de l'application le demande aussi). */
  wake: () => void;
  promise: Promise<void>;
}
const pending = new Map<string, Pending>();
// Début du dernier rechargement de chaque partie, et durée du dernier, par dépôt.
const starts = new Map<string, ReloadStarts>();
const timings = new Map<string, { end: number; duration: number }>();
// Détail affiché calculé avec ou sans comptes de lignes, par dépôt.
const detailStats = new Map<string, boolean>();

/**
 * Ce qui détermine l'historique : références, HEAD, remises, portée du graphe, branches
 * masquées.
 */
function historyKey(
  info: RepoInfo,
  refs: RefInfo[],
  stashes: StashInfo[],
  includeStashes: boolean,
  path: string,
) {
  return JSON.stringify([
    info.head.commit,
    refs.map((r) => `${r.name} ${r.target}`),
    includeStashes ? stashes.map((s) => s.id) : null,
    scopeOf(path),
    hiddenPatternsOf(path),
  ]);
}

/**
 * Nombre de fichiers modifiés et en conflit, déduit de l'état : `openRepo` ne les calcule
 * pas ici (`counts: false`), ce serait parcourir deux fois toute la copie de travail.
 */
function withCounts(info: RepoInfo, status: WorkingStatus): RepoInfo {
  const paths = new Set<string>();
  for (const f of status.staged) paths.add(f.path);
  for (const f of status.unstaged) paths.add(f.path);
  for (const f of status.conflicted) paths.add(f.path);
  return { ...info, changes: paths.size, conflicts: status.conflicted.length };
}

/**
 * Garde l'ancien objet s'il est identique au nouveau (comparaison de valeur, sans sérialiser
 * l'état de milliers de fichiers sur le fil principal).
 */
function same<T>(previous: T | null, next: T): T {
  return previous !== null && sameValue(previous, next) ? previous : next;
}

export const useRepos = create<ReposState>()((set, get) => {
  const patch = (path: string, p: Partial<RepoData> | ((r: RepoData) => Partial<RepoData>)) =>
    set((s) => {
      const repo = s.repos[path];
      if (!repo) return s;
      const changes = typeof p === 'function' ? p(repo) : p;
      // Rien de neuf (rechargement sans changement) : même état, aucun rendu.
      const keys = Object.keys(changes) as (keyof RepoData)[];
      if (keys.every((k) => Object.is(repo[k], changes[k]))) return s;
      return { repos: { ...s.repos, [path]: { ...repo, ...changes } } };
    });

  /**
   * État du dépôt. Au rechargement, ne sont relus que l'état de la copie de travail et/ou
   * les références selon `need`, et l'historique seulement si ce qui le détermine a changé
   * (références, HEAD, remises, portée) : une sauvegarde de fichier ne relit ni les
   * références ni des dizaines de milliers de commits.
   */
  async function fetchAll(path: string, limit: number, reuse: RepoData | null, need: ReloadNeed) {
    const { showStashesInGraph: includeStashes, lineCounts: lineStats } = useSettings.getState();
    const log = () => logInScope(path, { skip: 0, limit, includeStashes });
    if (!reuse?.commits.length) {
      // Premier chargement : l'état de la copie de travail (des secondes sur un très gros
      // dépôt) n'attend pas l'historique ; le graphe s'affiche, l'état suit (`statusLater`).
      const statusLater = backend.status(path, { lineStats });
      statusLater.catch(() => undefined);
      const [info, refs, page, stashes] = await Promise.all([
        backend.openRepo(path, { counts: false }),
        backend.refs(path),
        log(),
        backend.stashes(path),
      ]);
      const key = historyKey(info, refs, stashes, includeStashes, path);
      return { info, refs, page, stashes, status: null, statusLater, key, reused: false };
    }
    const refsToo = need.refs || !reuse.info;
    const [light, refs, stashes, status] = await Promise.all([
      refsToo ? backend.openRepo(path, { counts: false }) : null,
      refsToo ? backend.refs(path) : reuse.refs,
      refsToo ? backend.stashes(path) : reuse.stashes,
      need.status ? backend.status(path, { lineStats }) : null,
    ]);
    const base = light ?? (reuse.info as RepoInfo);
    const known = status ?? reuse.status;
    const info = known
      ? withCounts(base, known)
      : { ...base, changes: reuse.info?.changes ?? 0, conflicts: reuse.info?.conflicts ?? 0 };
    const key = historyKey(info, refs, stashes, includeStashes, path);
    const reused = logKeys.get(path) === key;
    const page = reused ? { commits: reuse.commits, hasMore: reuse.hasMore } : await log();
    return { info, refs, page, stashes, status, statusLater: null, key, reused };
  }

  async function reload(path: string, first: boolean, need: ReloadNeed = RELOAD_ALL) {
    const generation = (generations.get(path) ?? 0) + 1;
    generations.set(path, generation);
    const startedAt = Date.now();
    const previous = starts.get(path) ?? { status: 0, refs: 0 };
    starts.set(path, {
      status: first || need.status ? startedAt : previous.status,
      refs: first || need.refs ? startedAt : previous.refs,
    });
    const current = get().repos[path];
    const limit = first ? FIRST_PAGE : Math.max(PAGE_SIZE, current?.commits.length ?? 0);
    try {
      const fetched = await fetchAll(path, limit, first ? null : (current ?? null), need);
      timings.set(path, { end: Date.now(), duration: Date.now() - startedAt });
      if (generations.get(path) !== generation) return;
      // Clé de l'historique affiché, posée seulement quand il l'est vraiment.
      logKeys.set(path, fetched.key);
      patch(path, (repo) => {
        // Historique gardé : celui de l'état (une page a pu s'y ajouter entre-temps).
        const page = fetched.reused
          ? { commits: repo.commits, hasMore: repo.hasMore }
          : fetched.page;
        // Données inchangées : mêmes objets, pour que les composants ne se re-rendent pas.
        const info = same(repo.info, fetched.info);
        const refs = same(repo.refs, fetched.refs);
        const stashes = same(repo.stashes, fetched.stashes);
        const status = fetched.status ? same(repo.status, fetched.status) : repo.status;
        // Sélection : on garde le commit s'il existe encore, sinon les changements en cours
        // (s'il y en a) ou HEAD.
        let selection = repo.selection;
        const selectedId = selection?.kind === 'commit' ? selection.id : null;
        const stillThere = !!selectedId && page.commits.some((c) => c.id === selectedId);
        if (first || (selectedId && !stillThere)) {
          selection =
            info.changes > 0
              ? { kind: 'wip' }
              : info.head.commit
                ? { kind: 'commit', id: info.head.commit }
                : null;
        }
        return {
          info,
          refs,
          commits: page.commits,
          hasMore: page.hasMore,
          stashes,
          status,
          selection,
          loading: false,
          error: null,
          detail:
            selection?.kind === 'commit' && repo.detail?.id === selection.id ? repo.detail : null,
          view:
            repo.view.kind === 'conflicts' && info.state === 'clean'
              ? { kind: 'graph' }
              : repo.view,
        };
      });
      const selection = get().repos[path]?.selection;
      if (selection?.kind === 'commit') void loadDetail(path, selection.id);
      if (fetched.statusLater) {
        const status = await fetched.statusLater;
        if (generations.get(path) !== generation) return;
        patch(path, (repo) => {
          const info = withCounts(repo.info ?? fetched.info, status);
          // Sélection automatique (HEAD) encore en place : les changements en cours s'il y
          // en a, comme si l'état était arrivé avec le reste.
          const auto = repo.selection?.kind === 'commit' && repo.selection.id === info.head.commit;
          return {
            info: same(repo.info, info),
            status,
            ...(auto && info.changes > 0
              ? { selection: { kind: 'wip' as const }, detail: null }
              : {}),
          };
        });
      }
    } catch (error) {
      if (generations.get(path) !== generation) return;
      patch(path, {
        loading: false,
        error: errorText(error),
        errorCode: isEngineError(error) ? error.code : undefined,
      });
    }
  }

  async function loadDetail(path: string, id: string) {
    const lineStats = useSettings.getState().lineCounts;
    if (get().repos[path]?.detail?.id === id && detailStats.get(path) === lineStats) return;
    try {
      const detail = await backend.commitDetail(path, id, { lineStats });
      patch(path, (repo) => {
        if (repo.selection?.kind !== 'commit' || repo.selection.id !== id) return {};
        detailStats.set(path, lineStats);
        return { detail };
      });
    } catch {
      // Commit disparu entre-temps (rebase, reset) : le prochain rechargement corrige.
    }
  }

  /**
   * Rechargements en série par dépôt : un rechargement demandé pendant qu'un autre tourne
   * (rafale d'événements du watcher, gros dépôt où l'état prend des secondes) est reporté
   * après lui, et plusieurs demandes n'en font qu'une (leurs besoins réunis). Ceux de la
   * surveillance seule sont en plus espacés selon la durée du précédent (`watchDelay`) ;
   * ceux d'une opération de l'application partent aussitôt.
   */
  function queueRefresh(path: string, need: ReloadNeed, fromWatcher = false): Promise<void> {
    const queued = pending.get(path);
    if (queued) {
      queued.need = mergeNeeds(queued.need, need);
      if (!fromWatcher && queued.watcherOnly) {
        queued.watcherOnly = false;
        queued.wake();
      }
      return queued.promise;
    }
    const before = running.get(path);
    const entry = { need, watcherOnly: fromWatcher, wake: () => {} } as Pending;
    // Enregistrée avant de démarrer : la partie synchrone ci-dessous la retire déjà quand
    // rien n'est à attendre.
    pending.set(path, entry);
    entry.promise = (async () => {
      if (before) await before;
      if (entry.watcherOnly) {
        const wait = watchDelay(timings.get(path), Date.now());
        if (wait > 0)
          await new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, wait);
            entry.wake = () => {
              clearTimeout(timer);
              resolve();
            };
          });
      }
      if (pending.get(path) === entry) pending.delete(path);
      // Dépôt fermé entre-temps : rien à relire.
      if (!get().repos[path]) return;
      const run: Promise<void> = reload(path, false, entry.need).finally(() => {
        if (running.get(path) === run) running.delete(path);
      });
      running.set(path, run);
      await run;
    })();
    return entry.promise;
  }

  // Comptes de lignes activés ou désactivés : l'état et le détail affiché sont relus.
  useSettings.subscribe((s, previous) => {
    if (s.lineCounts === previous.lineCounts) return;
    for (const [path, repo] of Object.entries(get().repos)) {
      void queueRefresh(path, RELOAD_STATUS);
      if (repo.selection?.kind === 'commit') void loadDetail(path, repo.selection.id);
    }
  });

  return {
    repos: {},

    async load(path) {
      if (!get().repos[path]) set((s) => ({ repos: { ...s.repos, [path]: empty(path) } }));
      else patch(path, { loading: true, error: null });
      // Paramètres du dépôt avant l'historique : branches masquées, portée à l'ouverture.
      const settings = await useRepoSettings.getState().load(path, true);
      // Portée qui s'applique (dépôt, espace de travail, commun) ; « dernière » : rien à faire.
      const scope = settings?.effective.defaultScope;
      if (scope && scope !== 'last')
        useGraphScope
          .getState()
          .set(path, scope === 'current' ? { kind: 'current' } : ALL_BRANCHES);
      // Les rafraîchissements demandés pendant le premier chargement attendent sa fin.
      const run = reload(path, true).finally(() => {
        if (running.get(path) === run) running.delete(path);
      });
      running.set(path, run);
      await run;
      void get().refreshExtras(path);
    },

    refresh: (path) => (get().repos[path] ? queueRefresh(path, RELOAD_ALL) : Promise.resolve()),

    refreshStatus: (path) =>
      get().repos[path] ? queueRefresh(path, RELOAD_STATUS) : Promise.resolve(),

    changed(change) {
      if (!get().repos[change.path]) return;
      // Diff affiché d'un fichier modifié ailleurs (éditeur) : relu, même si l'état est le même.
      useFileChanges.getState().note(change);
      const need = needOf(change);
      if (!need.status && !need.refs) return;
      // Opération en cours (pull, checkout, stash…) : ses écritures intermédiaires (fichiers
      // à moitié extraits) ne s'affichent pas ; elle relit le dépôt à sa fin.
      if (isBusy(change.path)) return;
      if (isCovered(starts.get(change.path), need, change.at)) return;
      void queueRefresh(change.path, need, true);
    },

    async loadMore(path) {
      const repo = get().repos[path];
      if (!repo?.hasMore || repo.loading) return;
      patch(path, { loading: true });
      try {
        const page = await logInScope(path, {
          skip: repo.commits.length,
          limit: PAGE_SIZE,
          includeStashes: useSettings.getState().showStashesInGraph,
        });
        patch(path, (r) => {
          const commits = [...r.commits, ...page.commits];
          return { commits, hasMore: page.hasMore, loading: false };
        });
      } catch (error) {
        patch(path, { loading: false, error: errorText(error) });
      }
    },

    select(path, selection) {
      patch(path, (repo) => ({
        selection,
        detail:
          selection?.kind === 'commit' && repo.detail?.id === selection.id ? repo.detail : null,
        view: repo.view.kind === 'diff' ? { kind: 'graph' } : repo.view,
      }));
      if (selection?.kind === 'commit') void loadDetail(path, selection.id);
    },

    setView: (path, view) => patch(path, { view }),

    async loadPullRequests(path, accountId, filter = 'open') {
      const field = filter === 'open' ? 'prs' : 'otherPrs';
      patch(path, { prsLoading: true });
      try {
        const list = await backend.pullRequests(path, accountId, filter);
        patch(path, { [field]: list, prsLoading: false });
      } catch (error) {
        patch(path, {
          prsLoading: false,
          [field]: {
            supported: false,
            hosted: null,
            accountId: null,
            items: [],
            error: isEngineError(error) ? error : { code: 'unknown', detail: errorText(error) },
          },
        });
      }
    },

    async refreshExtras(path) {
      const [flow, lfs] = await Promise.all([
        backend.flowConfig(path).catch(() => null),
        backend.lfsInfo(path).catch(() => null),
      ]);
      patch(path, { flow, lfs });
    },

    patch: (path, p) => patch(path, p),

    async setGraphScope(path, scope) {
      useGraphScope.getState().set(path, scope);
      await get().refresh(path);
    },

    forget(path) {
      generations.delete(path);
      logKeys.delete(path);
      detailStats.delete(path);
      starts.delete(path);
      timings.delete(path);
      useFileChanges.getState().forget(path);
      set((s) => {
        const repos = { ...s.repos };
        delete repos[path];
        return { repos };
      });
    },
  };
});

/** Données d'un dépôt (astuce React : un sélecteur précis évite les rendus inutiles). */
export const useRepo = (path: string) => useRepos((s) => s.repos[path]);

/**
 * Un seul champ du dépôt : le composant n'est redessiné que quand ce champ change, pas à
 * chaque modification du dépôt (détail d'un commit chargé, état relu, pull requests…).
 *
 * Astuce React : un sélecteur zustand rend un composant à chaque fois que sa valeur de
 * retour change (`Object.is`). `useRepo(path)?.status` rend l'objet du dépôt entier, recréé
 * à la moindre modification ; `useRepoField(path, 'status')` ne rend que le champ.
 */
export const useRepoField = <K extends keyof RepoData>(path: string, field: K) =>
  useRepos((s) => s.repos[path]?.[field]);

// Espaces de travail ajoutés ou retirés : l'espace (et donc les règles) d'un dépôt peut
// changer. Règles relues, graphes rafraîchis là où les branches masquées ont changé ; seules
// les règles des espaces retirés quittent le cache (un éditeur ouvert garde les siennes).
// Astuce React : `subscribe` hors composant, sans rendu.
useWorkspaces.subscribe((s, previous) => {
  if (s.workspaces === previous.workspaces) return;
  const roots = new Set(s.workspaces.map((w) => w.path));
  const before = new Set(previous.workspaces.map((w) => w.path));
  if (roots.size === before.size && [...roots].every((r) => before.has(r))) return;
  useRepoSettings.setState((st) => ({
    workspaceRules: Object.fromEntries(
      Object.entries(st.workspaceRules).filter(([root]) => roots.has(root)),
    ),
  }));
  void useRepoSettings
    .getState()
    .reloadAll()
    .then((changed) => {
      for (const path of changed) void useRepos.getState().refresh(path);
    });
});
