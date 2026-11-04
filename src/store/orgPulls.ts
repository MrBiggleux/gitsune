import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { isEngineError, type EngineError } from '../i18n/errors';
import { backend } from '../lib/backend';
import { useAccounts } from './accounts';
import { matchesRepo, parseRepoPattern } from '../lib/repoPattern';
import type { AppError, OrgPullRequest, OrgRepos } from '../lib/types';

/** Liste des dépôts gardée ce temps-là (ms) avant d'être relue ; « Actualiser » la relit. */
const REPOS_TTL = 30 * 60_000;
/** Pull requests relues à l'ouverture du panneau au-delà de cet âge (ms). */
const PRS_TTL = 5 * 60_000;
/**
 * Sans filtre, au-delà de ce nombre de dépôts avec des PR ouvertes, rien n'est lu d'office
 * (grosse organisation : on filtre d'abord, ou on demande explicitement à tout lire).
 */
export const AUTO_LOAD_LIMIT = 150;

export type OrgPrFilter = 'all' | 'review' | 'mine';
export type OrgPrSort = 'updated' | 'created' | 'repo';

interface Loaded {
  /** Pull requests ouvertes par dépôt (dépôts déjà lus seulement). */
  byRepo: Record<string, OrgPullRequest[]>;
  failed: Record<string, AppError>;
  at: number;
}

interface OrgPullsState {
  /** Panneau affiché à l'accueil (sinon : la vue d'ensemble). */
  open: boolean;
  accountId: string | null;
  owner: string | null;
  filter: OrgPrFilter;
  sort: OrgPrSort;
  hideDrafts: boolean;
  /** Organisations de chaque compte (gardées d'une session à l'autre). */
  owners: Record<string, string[]>;
  /** Dépôts de chaque organisation (`compte|organisation`). */
  repos: Record<string, { data: OrgRepos; at: number }>;
  /** Pull requests lues (en mémoire seulement). */
  loaded: Record<string, Loaded>;
  busy: 'owners' | 'repos' | 'prs' | null;
  error: EngineError | null;
  set: (patch: Partial<OrgPullsState>) => void;
  loadOwners: (accountId: string) => Promise<void>;
  /** Lit ce qui manque (dépôts, puis PR des dépôts retenus) ; `force` : tout relire. */
  load: (force?: boolean, all?: boolean) => Promise<void>;
}

export const orgKey = (accountId: string, owner: string) => `${accountId}|${owner}`;

const asError = (e: unknown): EngineError =>
  isEngineError(e) ? e : { code: 'unknown', detail: String(e) };

/** Dépôts retenus par le filtre et qui ont des pull requests ouvertes. */
export function matchedRepos(data: OrgRepos | undefined, pattern: string) {
  if (!data) return { matched: [] as string[], withPrs: [] as string[] };
  const parsed = parseRepoPattern(pattern);
  const matched = data.repos.filter((r) => matchesRepo(parsed, r.name));
  return {
    matched: matched.map((r) => r.name),
    withPrs: matched.filter((r) => r.openPrs > 0).map((r) => r.name),
  };
}

/** La PR attend-elle la relecture du compte connecté ? */
export const awaitsMe = (pr: OrgPullRequest, viewer: string) =>
  pr.reviewers.some((r) => r.name === viewer && r.state === 'review-required');

/** Une lecture à la fois : une nouvelle demande attend la fin de la précédente. */
let running: Promise<void> | null = null;

/**
 * Pull requests d'une organisation GitHub, d'un groupe GitLab ou d'un projet Azure DevOps : ses dépôts (avec leur nombre de PR ouvertes,
 * gardés 30 minutes), filtrés par nom, puis les PR des seuls dépôts retenus qui en ont,
 * lues par lots. Affiner le filtre ne relit rien ; l'élargir ne lit que les nouveaux dépôts.
 */
export const useOrgPulls = create<OrgPullsState>()(
  persist(
    (set, get) => ({
      open: false,
      accountId: null,
      owner: null,
      filter: 'all',
      sort: 'updated',
      hideDrafts: false,
      owners: {},
      repos: {},
      loaded: {},
      busy: null,
      error: null,
      set: (patch) => set(patch),

      async loadOwners(accountId) {
        set({ busy: 'owners', error: null });
        try {
          const list = await backend.orgOwners(accountId);
          set((s) => ({ owners: { ...s.owners, [accountId]: list }, busy: null }));
          // Première organisation proposée d'office.
          if (get().accountId === accountId && !get().owner && list.length) set({ owner: list[0] });
        } catch (e) {
          set({ busy: null, error: asError(e) });
        }
      },

      async load(force = false, all = false) {
        while (running) await running;
        const job = (async () => {
          const { accountId, owner } = get();
          if (!accountId || !owner) return;
          const key = orgKey(accountId, owner);
          set({ error: null });
          try {
            let cached = get().repos[key];
            if (force || !cached || Date.now() - cached.at > REPOS_TTL) {
              set({ busy: 'repos' });
              const data = await backend.orgRepos(accountId, owner);
              cached = { data, at: Date.now() };
              set((s) => ({ repos: { ...s.repos, [key]: cached } }));
            }
            // Filtre des noms de dépôts : celui du compte (Comptes, ou le champ du panneau).
            const pattern =
              useAccounts.getState().accounts.find((a) => a.id === accountId)?.repoFilter ?? '';
            const { withPrs } = matchedRepos(cached.data, pattern);
            if (!all && !pattern.trim() && withPrs.length > AUTO_LOAD_LIMIT) return;
            const previous = get().loaded[key];
            const stale = !previous || Date.now() - previous.at > PRS_TTL;
            const wanted =
              force || stale ? withPrs : withPrs.filter((name) => !(name in previous.byRepo));
            if (!wanted.length) return;
            set({ busy: 'prs' });
            const result = await backend.orgPullRequests(accountId, owner, wanted);
            const byRepo: Record<string, OrgPullRequest[]> =
              force || stale ? {} : { ...previous.byRepo };
            for (const name of wanted) byRepo[name] = [];
            for (const pr of result.items) byRepo[pr.repo].push(pr);
            const failed = force || stale ? {} : { ...previous?.failed };
            for (const f of result.failed) failed[f.repo] = f.error;
            set((s) => ({ loaded: { ...s.loaded, [key]: { byRepo, failed, at: Date.now() } } }));
          } catch (e) {
            set({ error: asError(e) });
          } finally {
            set({ busy: null });
          }
        })();
        running = job;
        try {
          await job;
        } finally {
          running = null;
        }
      },
    }),
    {
      name: 'gitsune.orgPulls',
      version: 1,
      partialize: ({ accountId, owner, filter, sort, hideDrafts, owners, repos }) => ({
        accountId,
        owner,
        filter,
        sort,
        hideDrafts,
        owners,
        repos,
      }),
    },
  ),
);

/** Affiche le panneau des pull requests de l'organisation (accueil). */
export const openOrgPulls = () => useOrgPulls.setState({ open: true });
