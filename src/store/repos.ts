import { create } from 'zustand';
import { isEngineError } from '../i18n/errors';
import { backend } from '../lib/backend';
import type {
  CommitDetail,
  CommitSummary,
  DiffTarget,
  FlowConfig,
  LfsInfo,
  PrFilter,
  PullRequestList,
  RefInfo,
  RepoInfo,
  StashInfo,
  WorkingStatus,
} from '../lib/types';
import { ALL_BRANCHES, scopeBranch, scopeOf, useGraphScope, type GraphScope } from './graphScope';
import { useSettings } from './settings';
import { errorText } from './toasts';

/** Commits chargés par page dans le graphe. */
export const PAGE_SIZE = 1500;

export type Selection = { kind: 'wip' } | { kind: 'commit'; id: string } | null;

/** Contenu de la zone centrale d'un dépôt. */
export type CenterView =
  | { kind: 'graph' }
  | { kind: 'diff'; target: DiffTarget }
  | { kind: 'conflicts'; file: string | null }
  | { kind: 'prs' }
  | { kind: 'issues' }
  | { kind: 'stats' };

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
  try {
    return await backend.log(path, { ...options, branch });
  } catch (error) {
    if (!branch || !isEngineError(error) || error.code !== 'refNotFound') throw error;
    if (scope.kind === 'branch') useGraphScope.getState().set(path, ALL_BRANCHES);
    return backend.log(path, options);
  }
}

// Dernier rechargement lancé par dépôt : une réponse plus ancienne est ignorée.
const generations = new Map<string, number>();

export const useRepos = create<ReposState>()((set, get) => {
  const patch = (path: string, p: Partial<RepoData> | ((r: RepoData) => Partial<RepoData>)) =>
    set((s) => {
      const repo = s.repos[path];
      if (!repo) return s;
      return {
        repos: { ...s.repos, [path]: { ...repo, ...(typeof p === 'function' ? p(repo) : p) } },
      };
    });

  async function fetchAll(path: string, limit: number) {
    const includeStashes = useSettings.getState().showStashesInGraph;
    const [info, refs, page, stashes, status] = await Promise.all([
      backend.openRepo(path),
      backend.refs(path),
      logInScope(path, { skip: 0, limit, includeStashes }),
      backend.stashes(path),
      backend.status(path),
    ]);
    return { info, refs, page, stashes, status };
  }

  async function reload(path: string, first: boolean) {
    const generation = (generations.get(path) ?? 0) + 1;
    generations.set(path, generation);
    const current = get().repos[path];
    const limit = Math.max(PAGE_SIZE, current?.commits.length ?? 0);
    try {
      const { info, refs, page, stashes, status } = await fetchAll(path, limit);
      if (generations.get(path) !== generation) return;
      patch(path, (repo) => {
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
    if (get().repos[path]?.detail?.id === id) return;
    try {
      const detail = await backend.commitDetail(path, id);
      patch(path, (repo) =>
        repo.selection?.kind === 'commit' && repo.selection.id === id ? { detail } : {},
      );
    } catch {
      // Commit disparu entre-temps (rebase, reset) : le prochain rechargement corrige.
    }
  }

  return {
    repos: {},

    async load(path) {
      if (!get().repos[path]) set((s) => ({ repos: { ...s.repos, [path]: empty(path) } }));
      else patch(path, { loading: true, error: null });
      await reload(path, true);
      void get().refreshExtras(path);
    },

    refresh: (path) => (get().repos[path] ? reload(path, false) : Promise.resolve()),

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
