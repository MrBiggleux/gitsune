import { create } from 'zustand';
import { t } from '../i18n';
import { isEngineError, type EngineError } from '../i18n/errors';
import { accountOf, repoAccount } from '../lib/actions';
import { backend } from '../lib/backend';
import { DEFAULT_ISSUE_QUERY, isDefaultQuery } from '../lib/issues';
import type {
  Issue,
  IssueDetail,
  IssueList,
  IssueMeta,
  IssueQuery,
  IssueStateReason,
  IssueUpdate,
  NewIssue,
  ProjectBoard,
  ProjectList,
} from '../lib/types';
import { errorText, notify } from './toasts';

/** Onglet de la vue des issues : liste, ou tableaux des projets. */
export type IssuesTab = 'issues' | 'projects';
export type BoardMode = 'board' | 'table';

export interface IssuesData {
  /** Issues ouvertes sans filtre : compteur de la barre d'outils, barre latérale. */
  open: IssueList | null;
  /** Liste de la vue, selon `query`. */
  query: IssueQuery;
  list: IssueList | null;
  loading: boolean;
  selected: number | null;
  details: Record<number, IssueDetail>;
  detailError: EngineError | null;
  meta: IssueMeta | null;
  tab: IssuesTab;
  projects: ProjectList | null;
  projectsLoading: boolean;
  projectId: string | null;
  board: ProjectBoard | null;
  boardLoading: boolean;
  boardError: EngineError | null;
  boardMode: BoardMode;
}

const empty = (): IssuesData => ({
  open: null,
  query: DEFAULT_ISSUE_QUERY,
  list: null,
  loading: false,
  selected: null,
  details: {},
  detailError: null,
  meta: null,
  tab: 'issues',
  projects: null,
  projectsLoading: false,
  projectId: null,
  board: null,
  boardLoading: false,
  boardError: null,
  boardMode: 'board',
});

/** Erreur structurée, même pour une exception JavaScript. */
const asError = (error: unknown): EngineError =>
  isEngineError(error) ? error : { code: 'unknown', detail: errorText(error) };

/** Liste en échec (le moteur n'a pas pu répondre du tout). */
const failedList = (error: unknown): IssueList => ({
  supported: false,
  hosted: null,
  accountId: null,
  viewer: null,
  items: [],
  total: 0,
  error: asError(error),
});

interface IssuesState {
  repos: Record<string, IssuesData>;
  patch: (path: string, patch: Partial<IssuesData>) => void;
  /** Issues ouvertes en arrière-plan (ouverture du dépôt). */
  loadOpen: (path: string) => Promise<void>;
  /** Liste de la vue pour la requête courante. */
  load: (path: string) => Promise<void>;
  setQuery: (path: string, query: Partial<IssueQuery>) => void;
  select: (path: string, number: number | null) => void;
  loadDetail: (path: string, number: number) => Promise<void>;
  loadMeta: (path: string) => Promise<IssueMeta | null>;
  create: (path: string, issue: NewIssue) => Promise<Issue | undefined>;
  update: (path: string, number: number, update: IssueUpdate) => Promise<Issue | undefined>;
  setState: (
    path: string,
    number: number,
    closed: boolean,
    reason?: IssueStateReason,
  ) => Promise<void>;
  comment: (path: string, number: number, body: string) => Promise<boolean>;
  loadProjects: (path: string) => Promise<void>;
  openProject: (path: string, projectId: string) => Promise<void>;
  moveItem: (path: string, itemId: string, optionId: string | null) => Promise<void>;
  addToProject: (path: string, projectId: string, issue: Issue) => Promise<void>;
  /** Crée un projet lié au dépôt et l'ouvre ; `false` en cas d'échec (déjà signalé). */
  createProject: (path: string, title: string) => Promise<boolean>;
  forget: (path: string) => void;
}

// Dernière requête de liste par dépôt : une réponse plus ancienne est ignorée.
const generations = new Map<string, number>();

/**
 * Issues et projets par dépôt. Après une modification, l'issue renvoyée par l'hébergeur
 * remplace l'ancienne dans les listes (la recherche GitHub met quelques secondes à se
 * mettre à jour : recharger tout de suite montrerait l'ancien état). Même modèle pour
 * GitLab, Azure Boards et Bitbucket (voir le module de chaque hébergeur côté moteur).
 */
export const useIssues = create<IssuesState>()((set, get) => {
  const data = (path: string) => get().repos[path] ?? empty();
  const patch = (path: string, p: Partial<IssuesData> | ((d: IssuesData) => Partial<IssuesData>)) =>
    set((s) => {
      const current = s.repos[path] ?? empty();
      return {
        repos: {
          ...s.repos,
          [path]: { ...current, ...(typeof p === 'function' ? p(current) : p) },
        },
      };
    });

  /** Remplace une issue partout où elle apparaît (listes, détail). */
  const replace = (path: string, issue: Issue) =>
    patch(path, (d) => {
      const swap = (list: IssueList | null) =>
        list && { ...list, items: list.items.map((i) => (i.number === issue.number ? issue : i)) };
      const detail = d.details[issue.number];
      // L'issue fermée quitte la liste des ouvertes (et inversement).
      const open = d.open && {
        ...d.open,
        items:
          issue.state === 'open'
            ? d.open.items.some((i) => i.number === issue.number)
              ? d.open.items.map((i) => (i.number === issue.number ? issue : i))
              : [issue, ...d.open.items]
            : d.open.items.filter((i) => i.number !== issue.number),
      };
      return {
        open: open && { ...open, total: open.items.length },
        list: swap(d.list),
        details: detail ? { ...d.details, [issue.number]: { ...detail, issue } } : d.details,
        board: d.board && {
          ...d.board,
          items: d.board.items.map((i) =>
            i.contentId === issue.id
              ? {
                  ...i,
                  title: issue.title,
                  state: issue.state,
                  labels: issue.labels,
                  assignees: issue.assignees,
                }
              : i,
          ),
        },
      };
    });

  return {
    repos: {},
    patch: (path, p) => patch(path, p),

    async loadOpen(path) {
      try {
        const list = await backend.issues(path, await accountOf(path), DEFAULT_ISSUE_QUERY);
        patch(path, (d) => ({ open: list, list: isDefaultQuery(d.query) ? list : d.list }));
      } catch (error) {
        patch(path, { open: failedList(error) });
      }
    },

    async load(path) {
      const generation = (generations.get(path) ?? 0) + 1;
      generations.set(path, generation);
      const query = data(path).query;
      patch(path, { loading: true });
      try {
        const list = await backend.issues(path, await accountOf(path), query);
        if (generations.get(path) !== generation) return;
        patch(path, {
          list,
          loading: false,
          ...(isDefaultQuery(query) ? { open: list } : {}),
        });
      } catch (error) {
        if (generations.get(path) !== generation) return;
        patch(path, { list: failedList(error), loading: false });
      }
    },

    setQuery(path, query) {
      patch(path, (d) => ({ query: { ...d.query, ...query } }));
      void get().load(path);
    },

    select(path, number) {
      patch(path, { selected: number, detailError: null });
      if (number !== null) void get().loadDetail(path, number);
    },

    async loadDetail(path, number) {
      try {
        const detail = await backend.issueDetail(path, number, await accountOf(path));
        patch(path, (d) => ({ details: { ...d.details, [number]: detail }, detailError: null }));
      } catch (error) {
        patch(path, (d) => (d.selected === number ? { detailError: asError(error) } : {}));
      }
    },

    async loadMeta(path) {
      const current = data(path).meta;
      if (current) return current;
      try {
        const meta = await backend.issueMeta(path, await accountOf(path));
        patch(path, { meta });
        return meta;
      } catch (error) {
        notify.error(t('issues.errors.meta'), error);
        return null;
      }
    },

    async create(path, input) {
      try {
        const issue = await backend.createIssue(path, input, repoAccount(path));
        patch(path, (d) => ({
          open: d.open && { ...d.open, items: [issue, ...d.open.items], total: d.open.total + 1 },
          list:
            d.list && d.query.state !== 'closed'
              ? { ...d.list, items: [issue, ...d.list.items], total: d.list.total + 1 }
              : d.list,
        }));
        notify.success(t('issues.created', { number: String(issue.number) }));
        get().select(path, issue.number);
        return issue;
      } catch (error) {
        notify.error(t('issues.errors.create'), error);
        return undefined;
      }
    },

    async update(path, number, update) {
      try {
        const issue = await backend.updateIssue(path, number, update, repoAccount(path));
        replace(path, issue);
        return issue;
      } catch (error) {
        notify.error(t('issues.errors.update', { number: String(number) }), error);
        return undefined;
      }
    },

    async setState(path, number, closed, reason) {
      const issue = await get().update(path, number, {
        state: closed ? 'closed' : 'open',
        stateReason: reason ?? (closed ? 'completed' : 'reopened'),
      });
      if (issue) {
        notify.success(
          t(closed ? 'issues.closedToast' : 'issues.reopenedToast', {
            number: String(issue.number),
          }),
        );
      }
    },

    async comment(path, number, body) {
      try {
        const comment = await backend.commentIssue(path, number, body, repoAccount(path));
        patch(path, (d) => {
          const detail = d.details[number];
          const bump = (i: Issue) => (i.number === number ? { ...i, comments: i.comments + 1 } : i);
          return {
            details: detail
              ? {
                  ...d.details,
                  [number]: {
                    ...detail,
                    issue: bump(detail.issue),
                    comments: [...detail.comments, comment],
                  },
                }
              : d.details,
            list: d.list && { ...d.list, items: d.list.items.map(bump) },
            open: d.open && { ...d.open, items: d.open.items.map(bump) },
          };
        });
        return true;
      } catch (error) {
        notify.error(t('issues.errors.comment', { number: String(number) }), error);
        return false;
      }
    },

    async loadProjects(path) {
      patch(path, { projectsLoading: true });
      try {
        const projects = await backend.projects(path, await accountOf(path));
        patch(path, { projects, projectsLoading: false });
        const d = data(path);
        const first = projects.items.find((p) => !p.closed) ?? projects.items[0];
        const keep = projects.items.some((p) => p.id === d.projectId);
        if (!keep && first) void get().openProject(path, first.id);
      } catch (error) {
        patch(path, {
          projectsLoading: false,
          projects: {
            supported: false,
            hosted: null,
            accountId: null,
            items: [],
            error: asError(error),
          },
        });
      }
    },

    async openProject(path, projectId) {
      patch(path, { projectId, boardLoading: true, boardError: null });
      try {
        const board = await backend.projectBoard(path, projectId, await accountOf(path));
        patch(path, (d) => (d.projectId === projectId ? { board, boardLoading: false } : {}));
      } catch (error) {
        patch(path, (d) =>
          d.projectId === projectId ? { boardLoading: false, boardError: asError(error) } : {},
        );
      }
    },

    async moveItem(path, itemId, optionId) {
      const board = data(path).board;
      const field = board?.statusField;
      const item = board?.items.find((i) => i.id === itemId);
      if (!board || !field || !item || item.status === optionId) return;
      const setStatus = (status: string | null) =>
        patch(path, (d) =>
          d.board?.project.id === board.project.id
            ? {
                board: {
                  ...d.board,
                  items: d.board.items.map((i) => (i.id === itemId ? { ...i, status } : i)),
                },
              }
            : {},
        );
      // Optimiste : la carte change de colonne tout de suite, et revient en cas d'échec.
      const previous = item.status;
      setStatus(optionId);
      try {
        await backend.moveProjectItem(
          path,
          { projectId: board.project.id, itemId, fieldId: field.id, optionId },
          repoAccount(path),
        );
        const name =
          field.options.find((o) => o.id === optionId)?.name ?? t('issues.board.noStatus');
        // Le détail affiché garde le nom de la colonne à jour.
        patch(path, (d) => {
          const number = item.number;
          const detail = number !== null ? d.details[number] : undefined;
          if (!detail || number === null) return {};
          return {
            details: {
              ...d.details,
              [number]: {
                ...detail,
                projects: detail.projects.map((p) =>
                  p.itemId === itemId ? { ...p, status: optionId ? name : null } : p,
                ),
              },
            },
          };
        });
        // GitLab et Azure : la colonne découle de l'issue (étiquettes, état) ; le tableau et
        // les listes sont relus pour refléter ces changements.
        const provider = data(path).projects?.hosted?.provider;
        if (provider && provider !== 'github') {
          void backend
            .projectBoard(path, board.project.id, repoAccount(path))
            .then((fresh) =>
              patch(path, (d) => (d.projectId === board.project.id ? { board: fresh } : {})),
            )
            .catch(() => undefined);
          void get().load(path);
          void get().loadOpen(path);
          if (item.number !== null && data(path).details[item.number]) {
            void get().loadDetail(path, item.number);
          }
        }
      } catch (error) {
        setStatus(previous);
        notify.error(t('issues.errors.move'), error);
      }
    },

    async addToProject(path, projectId, issue) {
      try {
        await backend.addToProject(path, projectId, issue.id, repoAccount(path));
        const project = data(path).projects?.items.find((p) => p.id === projectId);
        notify.success(
          t('issues.addedToProject', {
            number: String(issue.number),
            project: project?.title ?? '',
          }),
        );
        void get().loadDetail(path, issue.number);
        if (data(path).projectId === projectId) void get().openProject(path, projectId);
      } catch (error) {
        notify.error(t('issues.errors.addToProject'), error);
      }
    },

    async createProject(path, title) {
      try {
        const project = await backend.createProject(path, title, repoAccount(path));
        patch(path, (d) =>
          d.projects
            ? {
                projects: {
                  ...d.projects,
                  items: [project, ...d.projects.items.filter((p) => p.id !== project.id)],
                },
              }
            : {},
        );
        notify.success(t('issues.board.created', { name: project.title }));
        void get().openProject(path, project.id);
        return true;
      } catch (error) {
        notify.error(t('issues.errors.createProject'), error);
        return false;
      }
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

const EMPTY = empty();

/** Données d'issues d'un dépôt (astuce React : un sélecteur précis évite les rendus inutiles). */
export const useRepoIssues = (path: string) => useIssues((s) => s.repos[path] ?? EMPTY);
