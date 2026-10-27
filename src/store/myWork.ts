import { create } from 'zustand';
import { isEngineError, type EngineError } from '../i18n/errors';
import { backend } from '../lib/backend';
import type { MyPullRequests, RepoWork } from '../lib/types';
import { useOrgPulls } from './orgPulls';

/** Pull requests relues à l'ouverture du panneau au-delà de cet âge (ms). */
const PRS_TTL = 5 * 60_000;

interface MyWorkState {
  /** Panneau affiché à l'accueil (sinon : la vue d'ensemble). */
  open: boolean;
  repos: RepoWork[] | null;
  prs: MyPullRequests[] | null;
  prsAt: number;
  busy: { repos: boolean; prs: boolean };
  error: EngineError | null;
  /** Relit les dépôts (local, rapide) et, si elles ont vieilli ou si `force`, les PR. */
  load: (paths: string[], emails: string[], force?: boolean) => Promise<void>;
  /** Relit seulement les PR (surveillance des relectures demandées). */
  refreshPrs: () => Promise<void>;
}

const asError = (e: unknown): EngineError =>
  isEngineError(e) ? e : { code: 'unknown', detail: String(e) };

/**
 * « Mon travail » : branches à pousser des dépôts récents (moteur local, sans réseau) et
 * pull requests de chaque compte (quelques requêtes par compte, gardées 5 minutes).
 */
export const useMyWork = create<MyWorkState>()((set, get) => ({
  open: false,
  repos: null,
  prs: null,
  prsAt: 0,
  busy: { repos: false, prs: false },
  error: null,
  async load(paths, emails, force = false) {
    const stale = force || !get().prs || Date.now() - get().prsAt > PRS_TTL;
    set((s) => ({ busy: { repos: true, prs: s.busy.prs || stale }, error: null }));
    const repos = backend.myWork(paths, emails).then(
      (list) => set((s) => ({ repos: list, busy: { ...s.busy, repos: false } })),
      (e) => set((s) => ({ error: asError(e), busy: { ...s.busy, repos: false } })),
    );
    const prs = stale
      ? backend.myPullRequests().then(
          (list) => set((s) => ({ prs: list, prsAt: Date.now(), busy: { ...s.busy, prs: false } })),
          (e) => set((s) => ({ error: asError(e), busy: { ...s.busy, prs: false } })),
        )
      : Promise.resolve();
    await Promise.all([repos, prs]);
  },
  async refreshPrs() {
    if (get().busy.prs) return;
    set((s) => ({ busy: { ...s.busy, prs: true } }));
    try {
      const list = await backend.myPullRequests();
      set({ prs: list, prsAt: Date.now() });
    } catch {
      // Surveillance discrète : une erreur réseau attend la vérification suivante.
    } finally {
      set((s) => ({ busy: { ...s.busy, prs: false } }));
    }
  },
}));

/** Affiche « Mon travail » à l'accueil (à la place du panneau des PR de l'organisation). */
export function openMyWork() {
  useOrgPulls.setState({ open: false });
  useMyWork.setState({ open: true });
}

// Un seul panneau à la fois : ouvrir celui de l'organisation ferme « Mon travail ».
useOrgPulls.subscribe((state, previous) => {
  if (state.open && !previous.open) useMyWork.setState({ open: false });
});
